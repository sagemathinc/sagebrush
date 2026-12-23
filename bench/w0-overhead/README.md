# W0 public overhead map

[Measured table](results/2026-12-23/table.md) · [Machine-readable results](results/2026-12-23/results.json) · [Transport proposal](../../design/w0-transport.md)

87 inputs, 166 runtime/input pairs. The native distribution provides the
Sage namespace. Its NumPy and SciPy are the installed upstream packages, so
those 22 timings are context only. MATLAB is CLI-only. Scalar integer gcd,
QQ arithmetic, pow, str and isqrt are out of scope.

## Reproduce on Linux

Start at the repository root with Node 24, pnpm, uv and the Rust toolchain installed.

```sh
pnpm install --frozen-lockfile
node scripts/wasm-fetch.mjs
pnpm run build
node scripts/build-cli.mjs
bash scripts/sync-python-package.sh
uv venv --python 3.14 engine/.venv
. engine/.venv/bin/activate
uv pip install maturin==1.17.0 numpy==2.5.1 scipy==1.18.1 threadpoolctl
(cd engine/py && CARGO_BUILD_JOBS=4 maturin build --release)
uv pip install engine/target/wheels/sagebrush-*.whl
cd bench/w0-overhead
python native.py
taskset -c 0 python collect.py
```

Choose one available CPU. This keeps the nd worker pool off, so the timed
nd_gemm_part does the entire product. Each mode/runtime gets a fresh
process. The recorded run ran these processes one at a time, alone on
its machine.
Logs can be rechecked with `python collect.py --summarize`
in the same environment. For a source archive, supply `--base SHA`.
The script rejects missing/duplicate rows and failed checks. Every sample
must make exactly the engine calls that `dispatches.json` lists for its
runtime, operation and size, with {} for Python alone. So a lost dispatch
is an error, never a Python row, and an intended routing change edits that
file. Generated MATLAB glue and logs are ignored.

To select a single operation or size, run these examples from the same directory.

```sh
export PYTHONPATH=../../engine/target/w0 SAGEBRUSH_ENGINE=wasm OPENBLAS_NUM_THREADS=1 RAYON_NUM_THREADS=1
python run.py sage 5 inv2
node --require ./probe.cjs ../../build/cli/pyjs.cjs --sage -c 'import run; run.main()' sage 5 mul6124
node --require ./probe.cjs ../../build/cli/pyjs.cjs run.py numeric 5 fft1024
```

## What the clocks include

`rows.json` groups [name, sizes, site, cause] by mode. Sites are relative
to `lib` except `numpy.ts` in `src/runtime`. One warm-up and five measured
calls use the same prepared objects. All three clocks are nested **in the
same call**. Every return, including warm-up, is verified outside the clocks.
The JSON timing triples are [median, minimum, maximum] in microseconds.
Raw sample columns use zero to record no elapsed engine or binding time
when the call map is empty. Summary times and ratios then use null.

* **a** times the direct call with its arguments already prepared. In
  `native.py` a temporary copy of the PyO3 crate wraps exactly the four
  generic Rust call sites and the dedicated modular-forms operations in the
  release binding. It builds under the ignored
  target directory. The checkout and installed wheel stay unchanged.
  Native dimensions sum the dimension formulas. Newform timing wraps the
  orbit and trace computations, including the factor callback once.
  `probe.cjs` wraps the corresponding wasm exports in memory in the CLI,
  also timing the runtime's TypeScript gemvT/N kernel. It checks the built
  symbols before running. The Rust and wasm dispatcher costs include
  parsing the submitted buffer and writing the reply inside the engine.
  This measures entry-point latency including the engine’s own wire handling.
* **b** is elapsed time in the packing, binding and unpacking wrappers
  minus a, subtracted per observation. The scopes are listed in
  `install_codecs`, and only the outermost running one counts. For example,
  nmod includes _mul_bin_call or _ech_bin_call and its separate row/word
  decoder. A kernel reads its reply run by run through _ech_row_runs. Each
  step of that generator is timed, and the caller's copy of the free
  columns between steps stays in the residual. Rank includes the
  linalg input check. qmul includes token conversion. The separate
  **bridge** triple measures just the inner binding less a, including
  admission, copies and signal checks. For numeric rows b and bridge
  coincide, covering matmul dispatch/layout, wasmPocketfft or nd wrappers.
  For number theory and forms, b also uses just the binding boundary.
  Both measures include fixed dispatch and timer costs. Neither includes
  later public object construction. Large differences between b and bridge
  locate costs a faster byte copy alone cannot remove.
* **c** surrounds the user operation with prepared operands, including
  result construction, excluding imports, verification and display.
  Sage mode imports the same Sage names as a session, with the harness in
  a plain Python module to keep generated indices as ordinary ints.
  `matlab.m` is translated by the CLI with `--matlab --emit`. Only its
  four statements are extracted into timed functions, retaining global
  lookups and output arity. Input and result orientation are translated
  outside the clock. No interpreter or subprocess startup is timed.

c/a and K = a/c divide medians. T is the median of paired b/(c−a) shares. The residual includes algorithm
control, coercion, public allocations and callbacks. F uses median c minus median a at the smallest input size,
including for the single-case ideals. This is a proxy for fixed overhead, already included in the other
columns. It includes size-dependent work at that input. For Python-only
paths F uses the whole smallest call. Independently taken medians need not
add exactly. Small kernels are sensitive to JIT, allocation and timer noise.

A composite makes more than one engine call, for example the three echelon
forms of a kernel or the two passes of fft2. A direct row makes one. a and b sum those boundaries per run.
For example, minimize(4) reaches three GEMVs, with BFGS itself in Python.
A composite c/a measures work outside those calls and cannot predict the
speedup of a replacement algorithm. Python rows have no dispatched kernel
for this operation. N/A preserves this distinction, including when a size
crosses a routing threshold. The site column names the fallback or caller.
No synthetic kernel is substituted.

## Inputs and checks

* Seeded dense products over the Mersenne primes use two independent
  Freivalds vectors. ZZ rank follows from strict diagonal dominance.
  Over GF(65537), a triangular block fixes nullity one and the basis must
  annihilate the matrix with a nonzero free coordinate. For minpoly the
  last coordinate vector is cyclic, so checking its image by Horner plus
  monicity and degree proves the polynomial. GF(2) inverse checks every
  column of the identity. Over QQ(√2), distinct nonzero triangular diagonal
  entries give the rank and all roots of both monic degree-n polynomials.
* The Galois group of xⁿ−2 has order 2 or 6 for n = 2 or 3 by irreducibility
  and the cubic discriminant. A fresh y²+y = x³−x model includes construction
  in the Tate row and avoids cached local data. Discriminant 37 and c4 = 48
  force I1 at 37. At level one the cusp dimension at weights 12 and 24 is
  k/12. Delta checks the expansion of q times the product of (1−qʲ)²⁴.
  E4 checks the divisor-cube sum. Both clear the two basis caches outside
  the clock, so n measures actual expansion to precision n.
* LLL uses random integral unit lower triangular bases. A returned integer
  orthonormal basis spans the same lattice. Exact Gram products check size
  reduction and Lovász with η = .51 and δ = .99. These are easy lattices.
* QQ products use denominators 3 and 5 and three random evaluations modulo
  65537 after clearing 15. Binary products use carryless integer multiplication
  and random evaluations in GF(256). Division checks the coefficient identity
  and remainder degree. Composition checks cyclic convolution modulo xⁿ−1.
  Multipoint is n public evaluations at seeded points, checked by integer
  Horner. Resultants eliminate x from xⁿ−y and x−y. Ideal checks use known
  generators and the saturation index, without a second Gröbner computation.
* Matrix, polynomial, ideal and array checks compare the ring or dtype and
  the shape or degree before the values.
* Real products use Freivalds or explicit sums. FFTs compare every
  coefficient with the closed form for a ramp, −n/2 + (n/2)cot(πk/n)i at
  k ≠ 0, which fixes the direction. Convolution checks moving sums. SciPy
  uses a quadratic optimum, exponential decay at every stored time point, a
  power integral and a unique zero-cost assignment.
  Multi_dot uses an n×16 by 16×n by n×16 chain of ones, giving 16n per entry.
  MATLAB checks A·X=b, RᵀR=A with positive diagonal, and PA=LU with triangular
  factors and an orthogonal permutation. n is side, length, degree, state
  dimension, integrand exponent or the small ideal example's parameter.

After collection, run `python mutants.py sage` and `python mutants.py numeric`
with the environment above. Run the same two commands and `mutants.py matlab`
with the preloaded CLI in place of Python. Each case must accept the real
output and reject every control: changed entries, wrong rings and dtypes,
missing or extra dimensions, a reversed FFT and truncated trajectories.

## Profiles outside timing

```sh
python study.py sage inv2 64 30
mkdir -p logs/profiles
node --cpu-prof --cpu-prof-dir=logs/profiles --require ./probe.cjs ../../build/cli/pyjs.cjs study.py sage inv2 64 30
python frames.py logs/profiles
```

The native summary uses cProfile self time. Node counts inclusive samples
with a Python frame below hot(), once per stack, excluding setup and checks.
Counts overlap. The table shows selected observations from an earlier run
of the same code on the same CPU model.

| Operation and repeats | Node frames (samples) | Native frames (self seconds) |
|---|---|---|
| mul89 24 ×8 | __mul__ 695, _coerce_pair 433 | _inexact .223, _coerce_pair .160 |
| mul61 64 ×75 | _mul_bin_call 438, _mul_rows 174, _mul_pack 164 | _mul_fill .226, _elt .149 |
| inv2 64 ×30 | _ech_pack 585, _islice 454 | _ech_pack .066, _elt .051 |
| minpoly 8 ×24 | left_kernel 948, _kernel_basis 852 | field __call__ .051, matrix __init__ .047 |
| mulQ 1024 ×35 | qmul 483, _make 403 | _norm .112, _qhex .069 |
| resultant 5 ×80 | _bareiss_det 490, _mp 279 | _mp .072, mpoly_call .026 |
| fft2 4 ×750 | _complex_nd 270, _transform 178 | upstream |
| minimize 4 ×100 | _minimize_bfgs 550, _line_search_wolfe12 352 | upstream |
| conv 256 ×40 | convolve 505, array 5 | upstream |
| lu 256 ×40 | lu_ 488, tri 110, tril 102, triu 95 | CLI only |
