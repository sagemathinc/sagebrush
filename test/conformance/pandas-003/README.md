# pandas qcut acceptance, batch 003

These34 independently authored synthetic probes record original public qcut behavior from CPython3.14.10/pandas3.1.0/NumPy2.5.1. They cover integer/explicit/unequal/partial quantiles, exact boundaries and original ordering, Series/list/ndarray/Index inputs, labels=False/custom labels, retbins/precision, ties/NaNs/empty/constant/all-missing data and common validation errors. The real reference has25 value results and9 call-error contracts. No protected course code, identifiers or data is included.

The source base and package metadata are in reference-pins.json. Current exact node-test CI3.14.10 governs this corpus rather than the historical optional oracle's3.14.9; pandas3.1.0 and NumPy2.5.1 agree across current owned metadata. Real versions are enforced in-process with explicit exceptions before observations. Official goldens are two byte-identical real recordings using the actual generating recorder hash in golden.json and provenance.json. No upstream reference implementation source was inspected.

**Current target status: pandas imports, but looking up qcut raises the registered NotImplementedError. This is ONE public API capability gap, blocking34 rows;0 exact structural or numerical agreements and0 tolerances.** It is not a missing pandas module,34 independent bugs, or evidence of target mathematics. KNOWN.json binds the exact lookup exception and all blocked IDs to the pandas area issue4162. An available qcut returning wrong data cannot use this exemption. No target scalar/metadata or qcut call behavior was observed beyond this lookup refusal.

The observer captures original type/module/dtype/shape before payload conversion; original Series/index names, axis types/dtypes/ordering and duplicate labels; Categorical kind, codes/dtypes/boxing, category-index ordering and ordered flag; original Interval endpoint types/values and closure; masks/missing positions; full retbins tuple/components and raw bins; and input before/after call state. Floats retain hexadecimal payloads/signed zero or explicit nonfinite markers. Original scalar metadata is retained before NumPy payload unboxing. No ordered data, codes, categories, masks or bins are sorted; JSON object-key order alone is immaterial. Pretty strings are never a substitute for category endpoints/raw bins. The observer does not compute another quantile partition or numerical expected answer. All comparisons default to exact, with no blanket tolerance. Matching reference errors are error contracts, not numerical agreement.

Setup/observation failures are explicitly separate prerequisite observations; only the qcut call captures a product-error contract. Reference setup/observer failures abort recording. Import and qcut lookup capabilities are separate. Warnings retain category/message with a source-free formatter installed before any reference import; no source lines or traceback context are used. Recorder-owned files are closed. CLI input/schema/count/release guards use explicit exceptions; exclusive output creation refuses overwriting immutable files. There are no bare operational asserts in any Python script.

Run after a source-matched normal build:

```sh
node --test dist/test/conformance-pandas-003.test.js
```

The harness builds the optional pandas package set from this same checkout, invokes the ordinary CLI, checks input/current-recorder/golden/historical-generator integrity, and compares ordered observations. It needs no reference Python installation. Missing/extra/reordered rows, unmarked mismatches, changed fixture hashes, exact KNOWN signature drift/removal and available-but-wrong output fail. Newly exact rows pass and are reported as newly exact; green TODO/capability results are not agreement. The harness deletes only its own explicitly created checkout-local directory.

The CPython-only recorder-contract-controls.py exercises normal/-O/PYTHONOPTIMIZE1/2 accepting/rejecting paths, including no-overwrite and invalid releases/schema/hash/count. observer-controls.py measures actual public qcut mutations in the real pinned packages, then replays these actual observations through the full normal target harness. Such replays are controls, not target behavior. All changed files are restored byte-for-byte, with historical generating hashes kept separate from current replay integrity. See controls-plan.md for the concrete control scope and limits.

The frozen Stage1 preflight commit81c35e8e and its immutable packet retain the original draft/history. No34-case program, expression, ID, intent or feature changed: Stage2 only removed unrecorded top-level input flags. Before final recording, the observer avoided unnecessary exported scalar-class dependencies, installed source-free warnings, replaced unsupported target argparse with explicit CLI parsing, distinguished lazy qcut-lookup refusal, and closed its own file handles. Preliminary captures contained recorder-owned ResourceWarnings; they remain private, unchanged and hash-bound as superseded diagnostics. The final pair preserves all34 case answers/metadata while removing those recorder-owned warnings; genuine API warning capture remains enabled. Canonical goldens were not hand-edited or numerically reconstructed.

CLEAN-ROOM: no upstream pandas/NumPy or other reference implementation/dependency source was read, searched or introspected. Only known owned code/metadata, synthetic fixtures and real public API execution were used. No product implementation change is made; the pandas area retains issue4162. Author READY requires independent correctness and TESTS review; it is not self-CLEAR.


## Narrow review carry

Two focused contracts extend the original 34 rows: integer `q=7` on eight consecutive values and a category label larger than the exact binary64 integer range. Original programs and IDs are unchanged. `history/round0` preserves the original cases, golden, provenance and generating recorder byte for byte. Final references were genuinely repeated with the pinned releases after the observer change.

Original integer scalar payloads now use `integer` with a canonical decimal string, after their original type/dtype is captured. This applies recursively to NumPy payloads, categories, indexes and shape dimensions; booleans retain boolean payloads. JSON parsing never rounds these original integers. Row, category, code, index and bin order remain exact.

The focused public-API wrong-grid and rounded-label controls replay through the ordinary harness with the capability registration retained. Reference/replay positives are controls, not target qcut agreement. The real target still has one lookup capability gap under pandas issue #4162. No observer failure is registered as a new exemption.

Deferred review backlog: duplicate-edge label counts, zero integer q, constant data with one quantile, nullable integer input, datetime input and positive warning coverage. Previously noted harness self-test gaps, pinning observer failures, historical metadata hashes and typography remain disclosed rather than silently broadened into this carry.
