# Sage preparser conformance, batch 001

These 128 independent requests compare exact public `preparse()` strings and the string value (or exception class) obtained by executing Sage source. Expected observations are recorded from SageMath 10.10; CI only needs Sagebrush.

Record a fresh golden from the repository root using a real Sage 10.10 installation:

```sh
sage -python test/conformance/sage-preparser-001/driver.py --oracle \
  test/conformance/sage-preparser-001/cases.json \
  test/conformance/sage-preparser-001/golden.json
```

The recorder asserts the oracle version, disables optional implicit multiplication for each request, and records the input and driver SHA-256 hashes. It calls public oracle APIs and executes programs in fresh namespaces. It never reads reference implementation source. Strings, whitespace and exception classes are compared exactly; error messages and physical filenames are not observations.

Build and run the CI test:

```sh
pnpm run build
node --test dist/test/conformance-sage-preparser-001.test.js
```

`KNOWN.json` annotates current disagreements without replacing the Sage expected value. An annotated case is accepted only when its observed result still matches the pinned observation. Another disagreement, an unannotated mismatch, a missing case or a failed process fails the test. A case that becomes exact remains green and emits `FIXED`; remove its obsolete annotation when landing the corresponding fix. `KNOWN` diagnostics distinguish text-only preparser differences from execution differences.

Cases target literals, powers and raw division; f-string fields and protected text; generator declarations; ellipsis ranges; and continuation/default-implicit-multiplication boundaries. The TypeScript transformer intentionally delegates some operations to the Sage grammar, so the runtime driver uses Sage-aware compilation of raw source for evaluation, alongside the separate public Python `preparse()` observation.
