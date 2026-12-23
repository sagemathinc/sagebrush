# Scoreboard, 2026-12-22

The scoreboard on master `1f5622498c`. The table puts the Dec 19 baseline beside today's run under the old scorer and under each scorer change of this PR, so what each one moved shows apart.

| group | Dec 19, 36c219de8d | today, old scorer | + run-in headings | + a talk's repeated lines once |
|---|---|---|---|---|
| **all** | 45.7% (210/460) | 47.0% (216/460) | 51.5% (237/460) | 51.5% (237/460) |
| astro-ph | 37.9% (11/29) | 31.0% (9/29) | 31.0% (9/29) | 31.0% (9/29) |
| cond-mat | 46.7% (14/30) | 50.0% (15/30) | 50.0% (15/30) | 50.0% (15/30) |
| cs | 37.8% (34/90) | 53.3% (48/90) | 53.3% (48/90) | 53.3% (48/90) |
| econ | 46.7% (7/15) | 46.7% (7/15) | 46.7% (7/15) | 46.7% (7/15) |
| eess | 60.0% (12/20) | 60.0% (12/20) | 60.0% (12/20) | 60.0% (12/20) |
| gr-qc | 60.0% (9/15) | 73.3% (11/15) | 73.3% (11/15) | 73.3% (11/15) |
| hep-th | 25.0% (7/28) | 25.0% (7/28) | 25.0% (7/28) | 25.0% (7/28) |
| math | 65.1% (71/109) | 48.6% (53/109) | 67.9% (74/109) | 67.9% (74/109) |
| q-bio | 55.0% (11/20) | 70.0% (14/20) | 70.0% (14/20) | 70.0% (14/20) |
| q-fin | 60.0% (6/10) | 60.0% (6/10) | 60.0% (6/10) | 60.0% (6/10) |
| quant-ph | 37.9% (11/29) | 44.8% (13/29) | 44.8% (13/29) | 44.8% (13/29) |
| stat | 48.3% (14/29) | 62.1% (18/29) | 62.1% (18/29) | 62.1% (18/29) |
| talks | 8.3% (3/36) | 8.3% (3/36) | 8.3% (3/36) | 8.3% (3/36) |
| tag: beamer | 8.3% (3/36) | 8.3% (3/36) | 8.3% (3/36) | 8.3% (3/36) |
| tag: pgfplots | 22.5% (9/40) | 22.5% (9/40) | 22.5% (9/40) | 22.5% (9/40) |
| tag: tikz | 9.3% (10/108) | 8.3% (9/108) | 9.3% (10/108) | 9.3% (10/108) |
| tag: xelatex | 9.1% (2/22) | 9.1% (2/22) | 9.1% (2/22) | 9.1% (2/22) |

**Inputs**
- **Preview:** master `1f5622498c`, the merge of #22042. The CLI was built from it with `pnpm run build:cli`, after `scripts/wasm-fetch.mjs`. No commit touched `web/latex`, `src/latex-cli.ts` or `bench/latex` after `f26691ccd1`, scored earlier the same night.
- **Scorer:** `bench/latex/scoreboard.mjs` from this PR.
  - "today, old scorer" is `--old-headings --no-talk-dedupe`, which is the 2026-12-19 scorer's counting. Rescoring the earlier run with it reproduced that run's `scoreboard.json` exactly.
  - "+ run-in headings" is `--no-talk-dedupe` (headings counted at every level, `\\part` to `\\subparagraph`).
  - The last column is the default.
  - All three columns score the same run's saved outputs with `--rescore`, so they differ only by the scorer.
- **Corpus:** `corpus-large.json` at that commit, with all 469 archives verified against their sha256 pins.
- **TeX:** pdfTeX 3.141592653-2.6-1.40.25 (TeX Live 2023/Debian), `texlive-full` from Ubuntu 24.04.
- **Run:** a 16-CPU GCP spot VM (n2-standard-16), node 24.21.0, `--jobs 10`. It took 14.8 minutes and exited 0.
- **Results:** 460 of the 469 documents typeset, and all 460 render.

**What moved since Dec 19** (old scorer, 216 against 210):
- 24 documents that stopped inside their own `.sty` render again (#19573).
- 4 revtex papers rose a little on text. #19527, #20640 or both are plausible; they can't be separated.
- 20 amsart papers fell on the heading count alone, because #20923 draws their subsections run in, as the AMS classes do.
- Two papers (one aa, one aastex) dropped just under the text bar. Scoring every merge in between puts it at #20640 alone: natbib's notes now parse, which shows labels the PDF's author-year citations don't have. That went to its author.

**The scorer's changes:**
- **Run-in headings:** 21 math papers pass that the old count failed, and none goes the other way.
- **A talk's repeated lines once:** no document's pass changes. A number is set aside only as a page's own ("3", "Ann · 3", "3 / 20"), never in a value, a version or a title. The talks' median text score rises from 0.714 to 0.761, and 11 talks, not 9, clear the text bar. The two that newly clear it still fail on images, mostly theme logos (the graphics cluster).

**Files**
- `scoreboard.md`: every document's numbers.
- `clusters.md`: the failure clusters, under the final scorer.

The run's `scoreboard.json` and its per-document files are kept with the run, not committed; they list words from the documents.
