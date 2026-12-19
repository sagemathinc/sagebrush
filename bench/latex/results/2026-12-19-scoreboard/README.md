# Scoreboard baseline, 2026-12-19

This is the first baseline on the full corpus: 430 arXiv papers and 39 talks, against the 108 documents of 2026-12-18. It uses the landed scorer, on a master commit.

**Results.** 460 of the 469 documents typeset. 43 of those finished with a nonzero TeX exit, and they still count as typeset. Of the 460, 210 pass (45.7%) and all 460 render.

**Inputs**
- **Preview:** master `36c219de8d`, the merge of #19384. The CLI was built from it with `pnpm run build:cli`, after `scripts/wasm-fetch.mjs`.
- **Scorer:** `bench/latex/scoreboard.mjs` at that commit (blob `2af3b5cc`), the landed scorer of #18099.
- **Corpus:** `bench/latex/corpus-large.json` at that commit.
  - The archives came from a cache of earlier downloads. Nothing was fetched from arXiv again.
  - `corpus-build.mjs --restore` verified the 430 papers' sha256s and mains, and the scorer checks every archive's sha256 again before scoring it.
- **TeX:** pdfTeX 3.141592653-2.6-1.40.25 (TeX Live 2023/Debian), `texlive-full` from Ubuntu 24.04, with poppler-utils and latexmk.
- **Run:** a 16-CPU GCP spot VM (n2-standard-16), node 24.21.0, `--jobs 10`. It took 14.1 minutes and exited 0.

**Files**
- `scoreboard.md`: every document's numbers.
- `clusters.md`: the failure clusters with at least two failing documents. The 2,255 single-document clusters are left out here.

The run's `scoreboard.json` and its per-document files (PDF text, the preview's HTML, check's report) are kept with the run, not committed. They list words from the documents, which this repository's added-text checks don't take.

**A regression this run found.** #18131 (landed 21:11Z) reads a `.sty` beside the `.tex`. In this run, 43 documents stopped at a bound inside their own conference style, and the ACL documents lost their body after `acl.sty`. #19573 fixes both: 42 of the 43 render again. Their numbers here are the regression's, so the next baseline should come after #19573.
