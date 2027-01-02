# Stateless per-change size check

The `size-gate` job is a backstop, not a per-PR approval lane. Before each merge,
the merger reads every row of the PR's own CI size table and questions any large
single-PR jump, even below the backstop. A green CI result stands when master or
a track advances: do not merge the target into a PR just to remeasure size.
Resolve actual overlapping changes or conflicts normally.

## Rule

For each existing bundle, CI compares base and tested-merge bytes. It fails when growth
exceeds **both 2% of that bundle's base and 50,000 bytes**:

```js
delta > Math.max(Math.floor(base / 50), 50_000)
```

The exact boundary passes. These are decimal KB, not KiB. The absolute allowance
avoids noisy percentage failures on small bundles; the percentage allowance
scales with large bundles. This deliberately permissive check catches big
regressions while the merger's row-by-row checklist catches smaller ones.
Bundles are checked individually: a shrink never offsets another bundle's
growth. Bundles absent from the base are listed as `new`, with base zero, but
do not fail the backstop: extracting a lazy chunk must not count its entire
size as growth. New bundles still require review in the merger's checklist.
An existing bundle with zero bytes is still gated. Removed bundles use merge zero.

### The examples gallery's content

The backstop above is for code. The examples gallery's content has its own
per-change limit: growth over **256,000 bytes** fails, whatever the base, and
the exact boundary passes. That content is in three bundles:

- `examples/corpus`, the corpus under `examples/`;
- `site/examples`, what the site serves of it under `/examples/`;
- `examples/index.json`, the catalog.

The site fetches it only when someone opens the gallery
(`web/examples/open.ts`). It's in neither of the service worker's lists, nor
the CLI. Holding a gallery to a code allowance would only push it into split PRs.

Two notes on the bundles:

- **The first-visit notebooks are the exception.** `web/build.ts` inlines the
  notebooks `web/examples/welcome.ts` names into every bundle, so they're in the
  initial download. They're measured as their own bundle, `examples/welcome`, and
  keep the code backstop. The measurement reads the list from `welcome.ts`, and
  fails if it can't.
- **The desktop app** builds the gallery into its installer
  (`app/build-examples.ts`). This gate doesn't measure the installer, so the
  content limit lets the installer grow by up to the same 256,000 bytes per change.
  For an installer of tens of MB, that was accepted.

### The LaTeX editor's group and its lazy chunks

The editor's group (`latex/group` and `latex/group.gzip`) fails above **1% of its
base**, with no floor. Each lazy chunk has two rows, `latex/sagebrush-latex-<name>`
and `….gzip`, and fails when either grows over its limit:

| row | limit |
|---|---|
| raw | 2% of the base, at least 1,024 bytes |
| gzip | 2% of the base, at least 400 bytes |

Most chunks are a few KB, so the general 50,000 bytes would never stop one. The
exact boundary passes. Over it, make the change smaller or get a size review's
`size-accepted` (below). Every chunk's rows are in the table, also when nothing
grew.

`scripts/latex-group.mjs` keeps one long-term ceiling per chunk, in whole KiB,
with what must stay out of the chunk. The size review may raise a chunk's; the
group's own (`LATEX_CAPS`) takes the coordinator's ruling. A new chunk needs
its line there in the same pull request: without one,
`scripts/test-latex-group-budget.mjs` fails. No file holds a chunk's exact size.

### The Agents page

The page (`web/agents`) has these rows, each under the general limit:

| row | what it holds |
|---|---|
| `page/start` | what every visit asks for: the page's HTML, with the styles and scripts put into it, and each script or style sheet the HTML names |
| `page/start.gzip` | the sum of each of those files' own gzip |
| `page/lazy/<name>` | a script, style sheet or WebAssembly file the page fetches later, such as `page/lazy/board`; the hash in a file's name is dropped |

The rows keep their names if the page moves from `/agents/` to the site's root.
The measurement fails if the page names a file that isn't in the build, if the
page's script is built and no page loads it, or if two files would share a row. The
gate fails if the start was measured on the base but not on the merge. A lazy
file's row may go. A new lazy file is reported as `new`, so the merger's
checklist is what asks whether code that left the start is fetched right after it.

The rows are what the build holds, not what a browser loads: the engine and the
notebook's script have their own rows, `engine/...`.

### The algorithm packs' WebAssembly

Two kinds of row have limits of their own. Both are also held to them when the
row is new, from a base of zero:

| row | limit |
|---|---|
| `engine/lib/algos/<area>.wasm` | 1,000,000 bytes in all, so a change may add what is left to that |
| `cli/sagebrush-algos.bin` | 1,500,000 bytes a change, and 16,000,000 in all |

An area's module is fetched at the first call into it, so what a person waits
for is its whole size. The second file holds all the modules for the
command-line program and grows with each group of packs. The limit in all was
8,000,000 bytes until Dec 30, 2026. The file leaves the programs for computers
once the packs run natively there. The exact boundary passes. A pack's Python
files keep the rule at the top of this page.

### Track pulls

A track's pull into master (`track/math`, `track/numeric`, ...) sums every pull
request that landed on the track, and each of those already passed this
backstop against the track. So a pull request with the **`track-pull`** label
is measured and reported as usual, but growth over the backstop doesn't fail
it: the step prints a warning, and the merger reads every row of the table
before merging. Only growth is excused: missing or mismatched records, another
recipe or toolchain still fail closed. In the merge
queue the label is read from the queued pull request (`gh-readonly-queue/.../pr-N-...`),
so a track pull goes into the queue alone. Only the merger applies the label,
only to a track's pull into master (decided by William, Nov 22 2026).

### Accepted growth

Growth that the merger accepts after the size checklist (the ruling on #1697,
Nov 23 2026) is excused the same way, but only for one exact head. The acceptance
is a comment on the pull request whose whole text is `size-accepted <sha>`, with
the head's full 40-hex sha. It must be made by a user with write, maintain or
admin permission on the repository. The gate reads each commenter's permission
from the collaborators permission API with the job's token; a lookup that fails
is not an acceptance. It doesn't use the comment's `author_association`, which
reads a private member of the organization as `CONTRIBUTOR` (Nov 30 2026: the
organization has no public members, so no acceptance ever passed). The
gate reads the comments from the API when it runs, never from the event's
payload, and matches them against the head that run measures: the pull request's
head, or, in the merge queue, the queued pull request's head. A new push needs a
new acceptance. In the queue, an acceptance counts only for a group of that one
pull request. Its entry must be built on the target branch's head, and the
queued commit's tree must be the accepted head merged onto it. The queue builds
cumulative groups, so an acceptance in a later entry would otherwise cover an
earlier entry's growth too. A size-accepted pull request therefore merges alone,
as a track pull does. The `size-accepted` label is only a marker for people and no
longer counts, because it carried over to a later push (#2315, Nov 28 2026). If
the comments or the head can't be read, the gate fails.

### Master merges into a track

The other direction: a change into a track (a pull request, a queue entry or a
push onto `track/*`) that merges master in brings every master pull request
since the track's last sync, and each of those already passed this backstop on
master. So such a change is also measured against the master commit it merges
(its "side": the newest commit on `origin/master`'s first-parent line that the
tested commit contains, when the track's base doesn't already contain it; track
work that master merged in turn is never a side), and a bundle fails only when its
growth is over the limit against **both** the track's base and that master
commit. A byte present in either parent was gated where it landed. A bundle the
master side doesn't have is the track's own, gated against the base alone.
The size-base job builds and records the side (`side-record.json`) beside the
base, under the same recipe and pins; a missing or mismatched side record fails
closed, as a base record does. A change into a track that brings no new master
commits has no side and is gated as before. When one bundle's growth is over the
limit against both parents (the track's own growth and master's each too large
for it), the sync fails: sync master in smaller steps, or ask the merger for a
ruling. (Ruling by the coordinator, Nov 26 2026,
after a master sync into `track/numeric` carried 85 master pull requests' growth
as one transition.)

There are no stored budgets, growth markers, tightness rules, epochs, or
old-toolchain migration builds. No allowance is carried forward or refilled.

## Measurement and CI

CI builds the event's base and tested merge with pinned Bun 1.4.4 and Node
24.22.3. Both records use the current run's measurement script. It preserves
the existing bundle census and normalization: checkout paths and the known
VERSION/BUILD_ID assignments only. Each expected assignment count is checked.
Records bind the repository, commit, tree, recipe hash, toolchain, event, run,
attempt and producer job. A record from an earlier attempt of the same run is
accepted, so GitHub's "Re-run failed jobs" works for the gate: the jobs that
passed keep their records. A later attempt's is refused. Missing, malformed, oversized or mismatched records
fail closed. The job summary contains every bundle's base, merge, delta and
limit; the JSON records and result remain downloadable CI artifacts.

For a PR, the base is the tested merge's first parent, and the second parent
must be the PR head. Merge queues use their tested base; pushes use the event's
`before` commit. A manual branch run compares with its merge-base with master,
without requiring an update from master. Runs without a base report absolute
sizes only. The classifier can skip builds only for changes with no measured
or gate inputs; failed or skipped required measurement jobs fail closed.

The independent browser/LaTeX caps, heap checks, offline caps, and optional
package-leak checks are unchanged. The legacy `size-budget.json` total census
remains report-only; it is not this gate's baseline.

## Merger checklist

1. Verify the PR's own CI is green, including `size-gate`.
2. Read every bundle row, including added and removed bundles.
3. Question a large or surprising single-PR jump, even if the backstop passes.
4. Do not request a size remeasure merely because master or a track moved.

## Local tests

```sh
node scripts/test-size-measure.mjs
node scripts/test-latex-group-budget.mjs   # needs bun web/build.ts first
node scripts/test-npm-pack-metrics.mjs
```
