# Structured artist observer and control plan

Status: Stage 2 implemented in observe.py, contract.py, record.py and the normal
Node harness. The Python area owns implementation. The original plan is retained
below as its contract; measured results and limits are in README.md.

## Observation sequence

A later driver imports only the pinned packages after execution is released.
Before every row it closes all figures and resets rc defaults. Each row uses a
fresh 4 by 3 inch Agg figure at 100 dpi. The draft `prepare` creates the axes;
`operation` is the API under test; `after` contains explicit public mutations.
These are separate phases, not a single try/except around the whole observer.

1. Capture axes state after prepare and before operation. Independently call
   get_xlim, get_ylim, get_autoscalex_on and get_autoscaley_on; retain each result
   and failure separately. Reading limits can resolve pending autoscaling; this
   is the declared observation phase, and is identical in reference and target.
2. Run operation, recording success or exception class/module/message/phase.
   Run after only if operation returned an artist. An after failure is separate
   from the operation and cannot erase its result or the axes channels.
3. Always capture axes after operation/after, even if operation, mutation or
   artist inspection failed. Record public patch/table collection classes and
   counts separately. Missing get_path or get_celld cannot skip these calls.
4. Capture artist fields individually, using the contract below. A field failure
   records its precise getter and phase. Unknown encoder failures stop recording;
   they are infrastructure errors, not target capability observations.
5. Rows marked layout take a construction snapshot first, disable automatic font
   sizing via the stated after action, then call fig.canvas.draw(). Capture its
   success/error and repeat geometry and axes channels regardless of the artist
   snapshot result. Do not call relim/autoscale explicitly: that would alter the
   behavior under test. Construction-only rows never draw.
6. Capture warnings by category module/name, message and phase; never format a
   warning with a source line or traceback. Close the figure even on failure.

Every channel exists in every row with an explicit success/error/not-applicable
status. A failed operation does not manufacture an artist. No successful channel
can compensate for another wrong channel. Setup failures abort the run rather
than becoming function KNOWNs. Module import failure is a distinct batch error;
an available facade's missing function/getter is not module absence.

## Value encoding contract

Before any float/int conversion, iteration, tolist, or stringification, attach
original type module and qualified name to the returned object. Capture public
dtype string, shape with tuple metadata, ndim, and container kind where present.
No NumPy type is inferred from a converted Python float or list. Preserve nested
list/tuple distinctions, integer tuple mapping keys and original scalar versus
zero-dimensional array. Retain element metadata as well as the array envelope.

Only after metadata is saved, encode finite numeric values losslessly (binary64
hex for float64/Python float; exact decimal integer for integers). Signed zero,
NaN and each infinity are explicit tokens. Conversion of higher precision or an
unknown dtype must fail closed until its encoding is defined. Do not use a
method under test or a target convenience converter to define the reference
encoding. No repr-based class equivalence, blanket tolist or simplify checker.

Mappings retain their own class and every key's original tuple/element metadata;
canonicalize only the order of integer cell-key pairs for comparison. Preserve
sequence ordering, lengths, duplicates and all path codes exactly. Do not sort
vertices, text or cell records, or stringify keys into JSON object names.

## Artist fields

Arrow: returned artist class module/qualified name; path class and its original
vertices array metadata and ordered values, original codes (including None),
get_closed(), get_label(), get_fill(), get_facecolor(), get_edgecolor(),
get_linewidth(), get_alpha(), get_visible() and get_zorder(). Use public
get_path() and documented properties; no private arrow attributes or invented
width/head getters. Inputs state shaft/head/direction parameters. Only actual
path differences establish that those parameters were honored. A plain line or
a class-preserving polygon with a missing head must fail.

Table: returned class, get_label()/get_visible()/get_zorder(), and original
get_celld() mapping. For every original integer tuple key capture cell class,
get_xy(), get_width(), get_height(), visible_edges, get_path().codes and
vertices metadata, get_facecolor()/get_edgecolor()/get_linewidth(), and the
class of get_text() plus get_text(), get_horizontalalignment() and
get_verticalalignment() on that Text object. Record actual cells, never rebuild
text/keys from the input grid. Explicit field failure remains local; it must
not turn the entire table/limits record into an exemption.

Geometry has named phases. T04 checks construction state only: automatic row
header width fitting can use font metrics, so no post-layout row-header size is
promised. T11/T12 check public scale/setter results before a draw can relayout
those cells. Other valid tables have explicit bbox or column widths and no
row-header fitting, automatic font shrinking or automatic column-width fitting.
No tight/constrained layout, image export, renderer/text extents, glyphs or
screenshots enter the observation. Stage 2 must verify two real recordings of
these phases are identical; unstable geometry stops that field for a policy
review, never receives an invented tolerance.

## Comparison and future KNOWN policy

Exact by default. No tolerance is approved in Stage 1. Types, containers, shapes,
classes, keys, counts, codes, strings, errors/warnings and nonfinite/sign tokens
stay exact. A later tolerance requires a named case/field, public semantic
reason, measured repeatability and an explicit bound; no artist-wide allclose.
No expected value is derived from target code or an echoed input.

After real recording, each target mismatch gets one area-owned work item with
issue, exact reference/current observation, field/phase and classification:
capability refusal, structured/boxing difference, or wrong geometry/limits.
A refusal contributes zero numeric agreement. Missing artist getters cannot
exempt wrong available limits; a partial observation cannot be called full
agreement. Any KNOWN must pin the full current channel signature, reject drift,
reject orphans/missing records, and flag newly exact rows for removal. All
unlisted differences fail. Preserve immutable goldens; keep historical generator
hashes distinct from integrity pins for the current scripts.

## Normal-harness control contracts

| Control | Case/channel | Required failure and restored positive |
| --- | --- | --- |
| Remove head vertices but retain class | A01 path | Reject at ordered geometry/count/codes; restore full real target replay |
| Ignore shaft/head width or head length | A05/A06/A07 versus A01 | Each sensitivity pair differs in real reference; force baseline geometry into variant, reject; restore |
| Ignore/reverse direction | A02/A03 path | Reject coordinates; a correct class/label cannot rescue it |
| Ignore head flags, overhang, half-shape | A08–A12 path | One mutation at a time rejects corresponding row; restore |
| Add head unconditionally | A14 path | Reject intentional headless geometry drift |
| Lose registration/label/style | A04/A15 counts/properties | Reject that channel even if path is correct |
| Change limits, artist getter also refuses | A01/A16 or T01 axes | Inject each fault separately and together; changed independent limits must remain unexempted |
| Drop cell, duplicate key, blank or swap text | T01/T03/T04/T10 mapping/text | Reject count/key/text; duplicate key must be caught before map construction |
| Ignore width/location/bbox precedence/scale/setter | T02/T07/T08/T11/T12 geometry | Reject selected local field, restore all mutated inputs/artifacts |
| Ignore alignment/colour/edges | T05/T06/T09/T13 | Reject exact selected public metadata |
| Accept invalid shape/ragged/no-content | A17/T14/T15 operation | Compare actual pinned reference error and phase, not predeclared text |
| Coerce scalar/0d/array, tuple/list, dtype/shape | Encoder controls plus real artist fields | Reject lost original metadata; preserve signed zero and order |
| Missing/altered golden, orphan/missing/drifted/newly exact KNOWN | Whole normal harness | Fail closed; immutable golden hashes unchanged after all controls |

Controls use the ordinary harness with fresh target execution, not saved-row
CLI shims. Comparator-only synthetic controls are labeled separately and never
counted as target or reference agreement. At least one exact structured arrow
and table restored-positive is required; capability gaps cannot satisfy it.
If the implementation is still absent, report acceptance blocked explicitly.

Before writing any recording, validate versions, source/case/observer hashes,
schema, row count, unique IDs/order and every channel in normal, python -O,
PYTHONOPTIMIZE=1 and =2 using explicit exceptions, never assert. Each mode needs
valid acceptance plus wrong-version/inventory/schema/provenance rejection and
rejection after partial output. Stage all prospective files, validate them,
then replace; rejection leaves every prior saved artifact byte-identical.
Test interrupted/error output and both acceptance/refusal payloads. Do not
execute even these controls until the separate Stage 2 resource release.
