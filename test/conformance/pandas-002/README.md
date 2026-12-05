# pandas numerical tables, batch 002

These 96 independently authored small examples exercise introductory numerical tables: 12 construction/dtype cases, 24 label/position selections, 24 comparison/missing-value masks, 24 scalar summaries and 12 table summaries. Synthetic integers, binary-exact fractions, boolean data, empty inputs and missing values are specified directly in `cases.json`; no external dataset or notebook code is included.

`golden.json` is immutable output recorded from **CPython 3.14.10, pandas 3.1.0 and NumPy 2.5.1** using `record.py --oracle`. The exact interpreter/package versions are asserted before output. The package pin follows the optional package's documented oracle; the interpreter follows the current CI pin. The older optional-package oracle's CPython 3.14.9 is not the interpreter used here. Recording used the documented wheel versions with no PyArrow installed, `OPENBLAS_CORETYPE=Haswell` and disabled AVX-512 CPU features; the packet records wheel hashes, dependency versions and NumPy runtime details.

Values, indices, columns, dtypes, missing-value positions and exceptions compare exactly. Floating results use hexadecimal double representations; all NaNs use an explicit marker. The recorder uses public indexing and list conversion to observe results. It never computes expected answers itself. `provenance.json` binds the input, recorder and raw golden bytes with SHA-256.

Three entries in `KNOWN.json` cover the same remaining work item: row-wise `DataFrame.sum(axis=1)` currently refuses valid tables. The real numerical expected outputs remain in the goldens. Unchanged known observations are reported as TODO; unexpected mismatches and changed known failures fail the test. A newly exact known row passes and reports its ID so the obsolete entry can be removed after review.

After a normal TypeScript build:

```sh
pnpm run build
node --test dist/test/conformance-pandas-002.test.js
```

The harness builds the optional pandas source package set from this same checkout, and runs the fresh CLI against it. It requires no reference Python installation or network access. It creates and removes only its own checkout-local private fixture directory.

The guard test proves missing/extra observations, unexpected mismatches, altered golden bytes, orphan known IDs and KNOWN drift fail. It also checks that newly exact known results pass and are reported. To record a separately reviewed replacement oracle, run the pinned interpreter with `record.py cases.json --oracle`; never derive goldens from Sagebrush, automatically update KNOWN, or change expected bytes to hide a failure.

CLEAN-ROOM: no reference source read. This attestation covers the restricted Sage, R, Octave and Magma implementation sources; none was accessed. Reference behavior was obtained by black-box execution.
