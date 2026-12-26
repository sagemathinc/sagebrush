# SymPy introductory symbolic fixtures, batch 001

These 72 independently authored real-reference cases cover 12 rational/symbol expressions, 24 ordinary derivatives, 18 substitutions and 18 elementary scalar or two-variable equilibrium solves. All inputs are synthetic small exact expressions; no external notebook code, identifiers or data is included. Differentiation/substitution are the primary introductory use cases; matrix APIs and exotic symbolic corners are outside this batch.

**Target status at recording: SymPy cannot be imported.** There are **zero exact target/reference comparisons and 72 blocked KNOWN rows, representing one missing public-module capability**, not 72 mathematical defects or evidence of agreement. `KNOWN.json` has one capability entry with all affected IDs and the exact observed import failure; there are no per-case math exemptions. If the module later imports, that exemption no longer excuses any incorrect result. Newly exact rows can pass but are reported so obsolete KNOWN coverage can be reviewed.

The explicitly chosen reference release is **SymPy 1.14.0**, with **mpmath 1.3.0** and **CPython 3.14.10**. No target SymPy module/catalog pin exists at the frozen base. This is a chosen public-release reference pin, not a target catalog pin. The release metadata URL/hash and that distinction are recorded in `provenance.json`. The recorder asserts all exact versions in process. Two independent real-reference runs produced identical golden bytes; `golden.json` is not inferred or produced from Sagebrush.

Scalar results use the public `sympy.srepr` of the original result. No simplify, equality, numerical substitution or secondary solve is used to check results. The actual returned `solve` container type is recorded before sorting. It must remain a list; tuple and set replacements fail even if their entries agree. Finite `solve` solution lists allow enumeration-order changes: their already serialized entries are sorted deterministically, preserving every entry and duplicate. Dictionary bindings are sorted by serialized key. The only accepted representation alternatives are these solution-list and dictionary-key permutations. Values, expression structure, binding names, multiplicity and all ordered results remain exact; algebraically equivalent alternative expression trees are not silently accepted.

After applying the test-only patch and building:

```sh
pnpm run build
node --test dist/test/conformance-sympy-001.test.js
```

The Node test needs no real SymPy installation. It validates version metadata, IDs, observation coverage and SHA-256 bindings for the input, recorder and immutable goldens. A missing/extra observation, unexpected result, altered golden or changed KNOWN capability failure fails. A separate guard test also proves that importing a module cannot hide wrong symbolic results. Current blocked rows are explicit TODOs and the summary prints `exact=0 KNOWN=72 capability-gaps=1`; green CI does not claim symbolic support.

To record a separately reviewed replacement, execute the pinned real interpreter with `record.py cases.json --oracle`. Never derive expected output from Sagebrush, automatically update KNOWN, or alter a golden to hide a failure.

CLEAN-ROOM: no reference source read. This attestation covers the restricted Sage, R, Octave and Magma implementation sources; none was accessed. Behavior was obtained through public API execution only.

Run the real-reference runtime controls after a normal build:

```sh
python test/conformance/sympy-001/observer-controls.py --python /absolute/pinned/python --evidence /existing/private/evidence
```

The runner temporarily wraps real public `solve` calls, executes the actual recorder, and replays the measured observations through the normal full Node harness. Tuple, set, changed-root and extra-duplicate mutations must fail; solution enumeration and dictionary binding permutations must pass. The actual target baseline is checked before and after and fixture bytes are restored exactly. The real-reference replays exercise the future available-module path; they do not claim target mathematical agreement. The prior 72 value observations and one target capability gap remain unchanged.
