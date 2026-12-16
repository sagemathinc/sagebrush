# Matplotlib arrow and table structured acceptance

This test-only corpus owns acceptance for Python plotting issues #4157 and
#4158. Product implementation remains with the Python area. It has 33 synthetic
introductory cases: 18 arrow and 15 table. The original 32 programs are unchanged;
A18 adds two subplots, selects the second through pyplot.sca, and calls
pyplot.arrow. This tests stateful registration rather than another geometry sample.

## Reference and history

The governing reference is CPython 3.14.10 / Matplotlib 3.11.1 / NumPy 2.5.1,
Agg, under pin ruling d0f7c539. No implementation source was read. The lone
get_legend catalog entry at 3.11.2 does not govern these APIs. The recorder checks
live versions before observing cases, executes twice, requires identical documents,
and validates schema, source hashes, inventory and phase coherence before writes.
All operational validation uses explicit exceptions and survives optimized Python.

history/original-32 retains the original three byte-identical recording files,
original provenance, generating scripts, inputs, KNOWN and environment. Its manifest
binds their unchanged bytes. These are historical evidence, not current recordings.
The current golden and both reference files come from two fresh real executions
of the extended observer. provenance.json records their actual generating hashes;
integrity.json separately binds every current file and historical file. The current
harness still pins current generating scripts exactly; comment-only maintenance of
that policy remains backlog. No historical hash was relabeled as a new generator.

## Observations and exact comparison

Original classes, scalar/container types, ndarray dtype/shape/ndim, path vertices
and codes are captured before conversion. Float payloads use exact binary encoding;
there are no numeric tolerances, equivalence simplifiers or pixel comparisons.
Arrow fields include effective vertices in data coordinates from the public
(artist.get_transform() - ax.transData).transform(raw_vertices) operation. Raw path
metadata remains independent. A public transform class channel is retained too.
This cancels the display-coordinate transform without recording pixels or fonts.

Arrow and table returns are compared by object identity against ax.patches or
ax.tables. The identity result is an explicit boolean channel, not inferred from
counts or equal geometry. Table cells retain typed integer tuple keys, text,
geometry, alignment and Text.get_visible(). Integer tuple keys are sorted only
when all keys satisfy the documented original Python-int pair policy; text and
original key types are not normalized away. Row-header automatic text fitting and
font extents remain excluded. Construction and explicitly requested layout phases
remain distinct; cell text visibility does not use screenshots or text extents.

Axes before/after, counts, and requested post-layout axes are captured independently
of operation, artist getter, mutation and layout failure. A18 additionally captures
the first axes' counts separately. Successful operations must retain a structured
artist with the recorded return type and an attempted mutation phase. Requested
layout must attempt drawing and retain artist applicability; construction cases
cannot fabricate layout results. Genuine operation/draw errors remain valid with
their independent axes channels intact.

## Target accounting and controls

The repaired harness replays an independently source-bound retained product runtime
at integration a836ebdd1fc87bc489d0809dd531a61bb7bd8d35 (submitted PR head
896e87741be28df528601de1d05bec9ced3c6f1c plus master
9b20aafba2fe63a7d1cafeac710f1cfc3637d356). The harness is freshly transpiled;
there is no fresh author product build or original-parent runtime claim. All 1,826
source/config blobs and all nine retained artifact sizes/hashes were independently
verified; the five Wasm engine input identities and actual binary hashes match.

All 33 rows are exact current capability signatures: 32 original arrow/table
entry-point refusals and A18's pyplot.sca prerequisite refusal. There are zero
structured-artist exact agreements and zero tolerance rows. Available limit values,
boxing differences and missing getter channels remain visible. KNOWN pins full
refusal messages, including search hints; wording changes intentionally cause drift.
Shared gaps are grouped in work-items.json rather than called 33 geometry bugs.

The ordinary harness rejects missing heads, ignored shaft width, reversed direction,
lost cells/keys/text/bbox/alignment/limits/metadata and getter refusal. Five focused
real-reference mutations independently reject wrong-first-axes registration,
distinct-copy arrow/table returns, a one-unit data transform displacement, and
hidden table text. Real reference controls prove sensitivity, not target agreement.
An available target limit mutation also rejects. Input/golden hash tampering, a
missing golden row, KNOWN removal and signature drift reject; restored positives pass.

The four-mode guard matrix invokes the exact recorder main with controlled child
documents: 92 checks across normal, -O, PYTHONOPTIMIZE=1 and =2. It rejects missing
successful artist/mutation/layout channels and incoherent phases while preserving
all four prior artifacts. Valid and genuine-error phase documents are accepted.
These guard simulations are not real reference or target replays. Separate live
reference version controls exercise all four Python modes. The guard's broad
ValueError/KeyError/TypeError rejection classification remains a disclosed note.

Guard scratch is an explicit private /tmp/sagebrush-mpl-artists-* parent outside
the repository, independent of TMPDIR. A process-group interruption control waits
until all four fixture-named sentinels exist, kills the guard and worker together,
verifies leftovers only outside the corpus, then removes only that exact owned
parent. Recorder staging remains inside its destination for replacement semantics.
A destination-directory partial-save case remains backlog; no atomicity claim is made.

## Inventory and review

prior-inventory.json preserves all 120 pilot plotting programs and the historical
eight normalized duplicate pairs. The original and added programs have 33 unique
normalized ASTs and no prior matches; none of the prior plotting or 100 seaborn
programs calls arrow/table. Deliberate parameter and current-axes contrasts have
distinct contracts. No course/customer material is used.

repair-disposition.md lists every reported material finding and nonblocking note.
Author repair READY is not independent CLEAR. Fresh independent Codex and actual
Claude review, plus the separately routed integration acceptance check, remain gates.

## Product status

Axes.arrow, pyplot.arrow, Axes.table, pyplot.table and pyplot.sca are now in
Sagebrush, with the observer primitives (get_autoscalex_on/get_autoscaley_on,
patches/tables and numpy.float64 limits). All 33 rows are exact against the
target, so KNOWN.json is empty and work-items.json records the resolution;
the target-accounting paragraphs above describe the corpus as recorded.
