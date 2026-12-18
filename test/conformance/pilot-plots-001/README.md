# Pilot plotting conformance 001

120 independently authored synthetic cases exercise ordinary plotting APIs selected from a private course API-frequency census. No course code, data, names or outputs are reproduced. This is a Matplotlib batch supporting the pilot plotting lane; it does not claim seaborn conformance.

The real reference is CPython 3.14.10, Matplotlib 3.11.1 and NumPy 2.5.1. Package versions are asserted inside the reference process. The Matplotlib and NumPy versions match their public catalog entries at the recorded source revision. `golden.json` is actual reference JSON stdout; the driver records software, libc, CPU, backend, environment and input/driver hashes. Two independent reference executions reproduced every outcome identically.

The observations are public line coordinates and labels, scatter offsets and sizes, quiver positions and vectors, axis limits, axis text, reference-line coordinates, histogram counts/bin edges and rectangle geometry. Pixels, rendered SVG and private artist internals are not used. Histogram numeric outputs have their own cases so an unsupported artist-container interface cannot mask numerical differences. Each case starts with fresh figure and rc state. Four dimension-validation cases record the real exception class, message and phase. Missing target observer APIs are named as gaps; those cases make no claim about rendering correctness.

Float leaves retain their exact IEEE 754 bytes in the recording. Histogram counts are the reference's float64 values, recorded as floats and never truncated to integers, so a fractional count cannot pass as its integer part. Replay permits $10^{-12}\max(1,|x|)$ absolute error for artist coordinates, limits and histogram counts and densities. Integers, labels, array shape/order, errors and warnings are exact; signed zero and nonfinite observations are exact. The report distinguishes bitwise exact matches from matches using this tolerance. The comparator has direct negative controls for shape/discrete/nonfinite/signed-zero drift.

`KNOWN.json` pins each current differing observation and explains it. Unlisted differences and changes to a pinned differing observation fail. A result newly matching the real reference goes green with a FIXED diagnostic. Remove its annotation after review. Do not replace real goldens with target observations. Every KNOWN case is also listed as a work item in the PR body and delivery report.

Build TypeScript and source-matching Wasm according to repository instructions, then run:

```sh
node --test dist/test/conformance-pilot-plots-001.test.js
```

To re-record, prepare the exact reference environment and run:

```sh
python3 test/conformance/pilot-plots-001/record.py --python /path/to/reference/python
```

The recorder validates a successful reference result before atomically replacing the selected golden file. A rejected recording leaves the previous file unchanged. The validation uses explicit checks, not `assert`, so it also holds under `python -O` or `PYTHONOPTIMIZE`; the reference process always runs with `PYTHONOPTIMIZE` removed, so the driver's own version asserts run too. Review golden changes against the reference and update provenance/annotations explicitly. The recorder reads no reference implementation source.

CLEAN-ROOM: no reference source read. Public APIs and oracle execution only.

Scatter axis limits are captured before artist getter access and compared with the real reference independently of KNOWN artist-interface gaps. The explicit-range histogram boundary case includes the upper endpoint and expects the reference counts [1, 1, 2].
