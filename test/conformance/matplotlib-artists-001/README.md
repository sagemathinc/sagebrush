# Matplotlib 3.11.1 arrow/table structured acceptance

32 independently synthetic contracts (17 arrow, 15 table) for issues #4157 and
#4158. The Python plotting area owns product implementation. This test/docs-only
corpus measures public artist structure, never pixels or font/text extents.

The executed reference is CPython 3.14.10, Matplotlib 3.11.1, NumPy 2.5.1, Agg.
Explicit in-process checks enforce these releases before capture. Coordinator
ruling d0f7c539 selects Matplotlib 3.11.1; the lone catalog get_legend 3.11.2 entry
is a normalization follow-up. Target facade release strings are not reference
pins. Only public APIs/documentation were used; no reference implementation
source or source introspection was read. Warning formatting is installed before
package imports/configuration and never prints a source line.

## Measured result and limits

Two real recordings from the final generating scripts are identical. The exact
recorded document is preserved as golden.json and both reference recording files.
Provenance pins their bytes and actual generating source hashes. Integrity pins
bind current observer/recorder/validation files and fixtures separately. Earlier
recordings made while adapting the observer are preserved privately, not edited
or relabeled as the final generation. Runtime metadata and wheel hashes are
measured separately; public metadata omits private paths and raw CPU feature maps.

The source-matched target imports its Matplotlib facade, then refuses all 32
requested operations: Axes.arrow / pyplot.arrow / Axes.table are unavailable.
There are **0 structurally exact rows, 32 capability-gap rows, 0 observed wrong
artist geometries and 0 tolerance rows**. These are shared missing capabilities,
not 32 wrong-number bugs. No absent-module exemption is used.

Original artist/container/path/cell metadata has not been verified on this target,
because no requested artist is returned. Structured restored positives run on
the real reference and are explicitly labeled as reference controls. Product
acceptance remains blocked on implementation; reference controls and pinned
KNOWN harness passes are not target conformance. Independent Codex and TESTS
review remain required; this author corpus is not an independent CLEAR.

Independent limits are observed before/after operation and after layout even
when the operation or artist getters fail. Existing target autoscale getter and
artist collection APIs also refuse, while available limits return tuples of
builtin floats where the reference returns original numpy.float64 scalars.
Equal displayed numbers with that boxing difference are not structural agreement.
Complete current rows are pinned, and every changed channel is enumerated in
KNOWN. A changed available limit cannot be excused by an unrelated refusal.
Work-items group these existing primitives and the requested capabilities under
the plotting area; no product implementation fix is included.

## Observer and comparison

observe.py captures original type/module, dtype, shape/ndim, nested containers,
ordered vertices/codes and integer tuple cell keys before numeric conversion.
Geometry establishes width/head/direction behavior; echoed arguments never do.
Construction and post-draw layout are separate phases. Tables with automatic
row-header fitting are construction-only; explicit widths/bbox and disabled
automatic font shrinking make the selected layout fields independent of text
extents. Public scale/setter results are observed before a draw can relayout them.
The repeated real recordings establish determinism for these phases on the
recorded environment. No numeric tolerance is approved; comparisons are exact.

contract.py validates every channel and metadata envelope using explicit
exceptions. Encoder/schema failures abort rather than becoming capability
KNOWNs. Mapping comparison canonicalizes only integer cell-key order; sequence
order, lengths, duplicates and original key/container types remain meaningful.
The normal Node harness validates integrity and historical generation bindings,
then executes the actual source-matched target. Unlisted differences, missing or
orphan KNOWNs, signature drift and newly exact KNOWNs fail closed.

record.py stages all four prospective saved artifacts only after both real
recordings pass version/source/schema/inventory/determinism checks. Rejected
candidates leave every old artifact byte-identical. guard_checks.py exercises
these checks in normal, -O, PYTHONOPTIMIZE=1 and =2 on saved real recordings;
these simulations are labeled and do not count as fresh oracle or target runs.
Live reference version-rejection and acceptance controls exercise all four modes
separately. No operational validation relies on a removable assert.

Normal-harness controls cover real-reference missing heads/ignored widths and
direction, lost/wrong-key cells, text, bbox, alignment, limits and metadata, plus
actual-target available-limit mutations and metadata loss. Hash/input/golden and
KNOWN controls fail, followed by restored real-reference and target baselines.
All mutated fixture bytes are restored. Source-matched Rust/Wasm and fresh
TypeScript/CLI builds are verified separately; no stale committed pin string is
accepted as proof of a binary's source.

## Deduplication and provenance

prior-inventory.json preserves all 120 prior pilot plotting IDs/programs and
normalized hashes from PR #3865, identical in the refreshed execution base.
The earlier 119-row report predates its histogram-edge addition. Eight old
normalized duplicate pairs are disclosed, unchanged. New programs are 32 unique
ASTs with no prior program matches. No standalone plot/scatter/quiver/histogram,
label or limits rows are added. FancyArrow geometry and keyed table cells differ
from those prior artist contracts. The current 100-row seaborn corpus has no
arrow/table call; existing annotation tests target different APIs. Deliberate
parameter contrasts and bbox-precedence pairs are sensitivity contracts, not
quota padding. preflight.json retains the historical Stage 1 pin/inventory state;
execution provenance records the refreshed build base.
