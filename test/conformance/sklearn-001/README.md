# Recorded scikit-learn conformance, batch 001

These 165 fixed public-API requests cover StandardScaler, MinMaxScaler, OneHotEncoder, PolynomialFeatures; classification/confusion/regression metrics; seeded train/test, KFold, StratifiedKFold and ShuffleSplit; dense LinearRegression, Ridge with the direct Cholesky solver; and KMeans with explicit initial centers, n_init=1 and Lloyd iterations. Fixed grids have no generated-data seed; splitters use random_state 0 or 17, and KMeans uses 7.

The target base does not yet ship a public `sklearn` package. Its kernel documentation (`lib/sagebrush/skltree.py`) names scikit-learn 1.9.1; no public-package catalog manifest/pin is present. This batch records that explicit reference version, without claiming estimator support or treating the known missing package as 165 newly discovered bugs. Each current import refusal is annotated independently so the reference requests become executable conformance checks as the package arrives.

Goldens are actual outputs of scikit-learn 1.9.1, NumPy 2.5.1 and SciPy 1.18.1 on CPython 3.14.10. The recording asserts exact versions and Haswell BLAS, one thread and disabled AVX-512 dispatch, and saves versions, CPU, NumPy configuration/runtime, inputs and recorder hashes. The same request program is used for reference and target, with fresh namespaces and captured warnings; no reference implementation source is read.

Record in that version-pinned reference environment:

```sh
OPENBLAS_CORETYPE=Haswell OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 \
NPY_DISABLE_CPU_FEATURES='X86_V4 AVX512_ICL AVX512_SPR' \
python test/conformance/sklearn-001/record.py \
  test/conformance/sklearn-001/cases.json --oracle \
  > test/conformance/sklearn-001/golden.json
```

Repeat the real recording and compare its `cases` observations exactly before accepting a new golden. Recording timestamps may differ. Before committing, replace the reference environment's install prefix in `oracle` with `<venv>/` and its host name with `<recording host>`: public text never names local paths or machines. Those metadata fields are not compared. CI only needs Sagebrush:

```sh
pnpm run build
node --test dist/test/conformance-sklearn-001.test.js
```

Observed types, array dtypes/shapes, integer and text values, exception classes/messages/phases and ordered warning classes/messages compare exactly. IEEE binary64 leaves are recorded as exact component bits; NaN payloads alone are canonicalized. Each input declares its comparison tolerance: zero for categorical/integer outputs and split indices; rtol=atol=1e-14 for metric arithmetic, 1e-12 for scaler arithmetic, and 1e-11 for direct linear solvers and KMeans. The stored real expected values are never rounded to fit those tolerances. Signed-zero differences are rejected when both values are zero; nonfinite values must match exactly. These tolerances allow arithmetic accumulation-order differences while retaining deterministic discrete properties. StandardScaler's unweighted sample count (`n_samples_seen_`, recorded as a float64) is a count, not arithmetic: the harness compares it exactly, outside the scaler tolerance.

`KNOWN.json` contains measured current target observations, separate from the real expected answers. A still-failing case is accepted only if its entire observation matches that pinned baseline; another failure is red. Becoming conforming passes with a FIXED diagnostic. Missing rows, failed child processes and serialization errors fail the harness. Known cases retain the real reference assertion for comparison, and should lose their annotation when implemented.
