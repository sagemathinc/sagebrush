# SymPy tutorial acceptance, batch 002

These 36 independently authored synthetic rows target introductory symbol creation, Rational constructor forms, sympify strings and kwargs, one-variable polynomial solve variants, and original numeric scalar boxing/comparison after substitution. Each row has a distinct public feature key. The earlier 72-row batch already covers ordinary two-integer nonintegral rationals, basic symbol arithmetic, derivatives, substitutions, linear/distinct-quadratic solves and two-variable systems; those parameter-only patterns are excluded here. No protected teaching code, identifiers or data is included.

The reference is CPython 3.14.10, SymPy 1.14.0 and mpmath 1.3.0, asserted in each real recording process. SymPy is the chosen public release pin, not an inferred target catalog pin. Goldens are recorded twice from the real packages. No reference implementation source is inspected.

The observer captures the original type module/name, optional public dtype/shape, container kind, fields and scalar text/value before conversion. It does not call simplify, srepr, a numerical equivalence checker or a second solve. Numerical comparisons are actual operations in the input programs. Ordered symbol tuples/lists stay ordered. Only explicitly marked solution-list enumeration, actual set enumeration and dictionary binding order are canonicalized; original container type, every field/value and every duplicate remain exact. The set=True solve result retains the original variable-list/solution-set tuple structure. No scalar boxing or required kwargs is erased. Alternative expression trees/text are not silently accepted.

After a normal build:

```sh
pnpm run build
node --test dist/test/conformance-sympy-002.test.js
```

The Node harness reads immutable fixtures without a reference Python dependency. KNOWN records exact current observations and area work items; a changed failure or unmarked mismatch fails. Only a real module import failure can use a capability gap; an available module with wrong values is not exempted. Newly exact known rows pass and report their IDs. Green CI is not evidence of agreement for KNOWN rows.

The separately runnable controls use the pinned real interpreter to mutate public solve results and mapping order, execute the actual observer, and replay measurements through the normal full harness. Reference replays exercise harness acceptance and are not target agreement. Missing results, wrong available-module results, altered golden bytes, KNOWN drift and missing exemptions must fail. Every temporary fixture is restored byte-for-byte; no product implementation file is modified.

CLEAN-ROOM: no reference source read. No Sage, R, Octave, Magma, SymPy or other reference implementation source was accessed; only documentation, existing test data and public execution were used.

At the frozen base, the public module imports. All 36 rows have explicit per-case KNOWN observations: 32 execution refusals/missing APIs or prerequisite kwargs, and four rows with matching displayed numeric/boolean values but different original scalar/boolean boxing. There is no carried missing-module exemption, no capability gap, and zero exact structural comparisons. These rows are acceptance work items under the existing tutorial API issue, not 36 independent numerical bugs.

The control runner compares every answer/capability/format field exactly and checks the explicit CPython, SymPy and mpmath release pins. Incidental oracle fields such as the CPython build timestamp do not determine answer equality; every real run retains its actual metadata in the raw reference record and reference-contract-controls.json. Immutable goldens and provenance are not rewritten. JSON-level equality preserves scalar boxing and distinguishes booleans from integers.

For the light reference-contract preflight without a target build:

```sh
python test/conformance/sympy-002/observer-controls.py --python /absolute/pinned/python --evidence /existing/private/evidence --reference-only
```

The preflight runs the actual real-reference observer, checks frozen fixture hashes, accepts a build-metadata-only variant, and rejects changed release pins, cases, scalar boxing, capability, missing cases and boolean-to-integer substitutions. The normal full runner executes these same checks before the existing target-harness replay controls. Reference-only mode makes no target-agreement claim.


Operational control validation uses explicit exceptions, including release/answer comparisons, fixture hashes, replay exits/diagnostic markers and byte restoration. Boolean unboxing executes outside validation expressions. These checks remain active with normal Python, `python -O`, `PYTHONOPTIMIZE=1` and `PYTHONOPTIMIZE=2`; full mode must be exercised separately in each mode using the pinned interpreter and a source-matched runtime. Its reference-contract controls also reject a changed format, and three additional integrity controls hash in-memory altered case/recorder/golden bytes individually and require the corresponding hash rejection; they never write the fixtures, so the reference-only preflight runs on read-only fixtures. Incidental build metadata remains provenance; original scalar types, boolean/integer distinctions, answers, capabilities and all five release pins stay exact. Reference replays are controls and do not establish target agreement.
