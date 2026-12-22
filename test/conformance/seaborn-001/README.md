# Seaborn public artist-data conformance 001

100 independently authored common-course cases cover scatterplot (20), lineplot (20), histplot (20), barplot (16), countplot (12), boxplot (8), and ordinary validation failures (4). Inputs and labels are synthetic. Private teaching materials supplied only API-frequency metadata; no course code, identifiers, data, names or outputs are copied.

No public seaborn package or catalog pin exists at the recorded target base. The chosen reference is the current public release seaborn 0.13.2, resolved from PyPI release metadata and recorded in pins.json. This is explicitly a new reference pin, not a catalog pin. The exact environment also asserts CPython 3.14.10, NumPy 2.5.1, pandas 3.1.0, Matplotlib 3.11.1 and SciPy 1.18.0. CPU/libc/backend/environment and input/driver/pin hashes are recorded by the oracle process.

Reference goldens come from real public API execution. They contain artist coordinates, sizes, rectangle geometry, path vertices in data coordinates with their path codes, counts, labels, limits and tick/legend data. No pixels, rendered SVG or reference source are read. Confidence bootstrapping is disabled with errorbar=None; histogram KDE is disabled. Other case choices are deterministic. Fresh figures and rc defaults isolate each observation. Import warnings use the same protocol in both runtimes. An import failure is a phase-labelled observation rather than a harness crash.

The initial target has one shared missing-package capability gap, producing 100 KNOWN import failures. These cases provide future real-reference coverage. They do not show agreement with seaborn, do not establish rendering differences, and do not represent 100 distinct newly discovered defects. Every case is listed as a work item in the PR body and report, owned by the plotting area.

Numeric artist fields retain IEEE 754 bytes and compare with $10^{-12}\max(1,|x|)$ tolerance. Integer counts, labels, shapes/order, warnings/errors, nonfinite and signed zero remain exact. Three validation cases match; the others are KNOWN, each with its reason. A previously KNOWN observation that becomes conforming goes green with an explicit FIXED diagnostic; an unmarked or changed mismatch fails. All recorded reference fields remain immutable. Golden/source hashes in provenance.json are verified independently of KNOWN.

After a source-matching build, replay with:

```sh
node --test dist/test/conformance-seaborn-001.test.js
```

To record again, use the exact real reference environment:

```sh
python3 test/conformance/seaborn-001/record.py --python /path/to/reference/python
```

The recorder validates IDs, versions, hashes and expected successful/error case categories before staging golden/provenance files. A rejected recording preserves saved artifacts. Multi-file promotion is not claimed transactional under arbitrary filesystem failure. Only exact temporary files created in the chosen output directory are removed; no parent/TMPDIR cleanup is used.

CLEAN-ROOM: no reference source read.
