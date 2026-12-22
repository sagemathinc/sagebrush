# SciPy user-guide conformance

The cases cover the [SciPy 1.18.0 User Guide](https://docs.scipy.org/doc/scipy-1.18.0/tutorial/index.html) chapters on linear algebra, optimization, integration, interpolation, statistics and special functions. Each case links to its section. The snippets retain the examples' inputs or use small, fixed samples of their numerical work. The RK45 integer evaluation grid probes an additional dtype boundary. Plotting, timing, native callbacks and Cython are outside this corpus. Eigen and SVD checks use residuals or reconstruction to allow valid sign choices for vectors.

Record with CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1. Use the x86-64 wheels with the following settings for a reproducible recording.

```sh
dir=test/conformance/td-scipy-userguide
export OPENBLAS_CORETYPE=Haswell OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
export NPY_DISABLE_CPU_FEATURES='X86_V4 AVX512_ICL AVX512_SPR'
python "$dir/record.py" "$dir/cases.json" --oracle > "$dir/golden.json"
python "$dir/record.py" "$dir/cases.json" --oracle > golden-repeat.json
cmp "$dir/golden.json" golden-repeat.json
```

The recorder preserves array shape and dtype, scalar dtype, sequence type, integers and text. Floating-point results are stored as binary64 bits, with NaN payloads canonicalized and complex numbers encoded by their components. The runner applies each case's tolerance only to finite floating-point leaves and checks zero signs when both values are zero. It compares exception class, message and phase and warning class, message and order exactly.

Build the CLI and run the corpus with Node. It uses the committed golden and needs only Sagebrush at test time.

```sh
pnpm run build
node scripts/wasm-fetch.mjs
node --test dist/test/conformance-td-scipy-userguide.test.js
```

The runner checks Sagebrush through `dist/src/cli.js`. Every case without a `KNOWN.json` entry must conform. Each known case must reproduce the full pinned observation. When one starts matching the oracle, the runner requires deleting its entry. A changed failure needs a fresh comparison against the original reference.
