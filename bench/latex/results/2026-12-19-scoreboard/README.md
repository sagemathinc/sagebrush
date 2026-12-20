# Scoreboard baseline, 2026-12-19

This is the first baseline on the full corpus: 430 arXiv papers and 39 talks, against the 109 documents of 2026-12-18 (108 typeset there, 460 here). It uses the landed scorer, on a master commit.

**Results.** 460 of the 469 documents typeset. 43 of those finished with a nonzero TeX exit, and they still count as typeset. Of the 460, 210 pass (45.7%) and all 460 render.

**Inputs**
- **Preview:** master `36c219de8d`, the merge of #19384. The CLI was built from it with `pnpm run build:cli`, after `scripts/wasm-fetch.mjs`.
- **Scorer:** `bench/latex/scoreboard.mjs` at that commit (blob `2af3b5cc`). That is #18099's scorer as landed (`2622cd140`, blob `fa3d2c17`) plus the later changes from #18179 and #19088. Its text tokens are not #18099's: for example, KaTeX's `x_j+w_m` against the reference text `xj wm` scores Dice 1 here and 0 under `fa3d2c17`. Reproduce the scoring with blob `2af3b5cc`.
- **Corpus:** `bench/latex/corpus-large.json` at that commit.
  - The archives came from a cache of earlier downloads. Nothing was fetched from arXiv again.
  - `corpus-build.mjs --restore` verified the 430 papers' sha256s and mains, and the scorer checks every archive's sha256 again before scoring it.
- **TeX:** pdfTeX 3.141592653-2.6-1.40.25 (TeX Live 2023/Debian), `texlive-full` from Ubuntu 24.04, with poppler-utils and latexmk.
- **Run:** a 16-CPU GCP spot VM (n2-standard-16), node 24.21.0, `--jobs 10`. It took 14.1 minutes and exited 0.

**Files**
- `scoreboard.md`: every document's numbers.
- `clusters.md`: the failure clusters with at least two failing documents. The 2,255 single-document clusters are left out here.

The run's `scoreboard.json` and its per-document files (PDF text, the preview's HTML, check's report) are kept with the run, not committed. They list words from the documents, which this repository's added-text checks don't take.

**A regression this run found.** #18131 (landed 21:11Z) reads a `.sty` beside the `.tex`.
- **Stopped documents:** 43 documents stopped at a bound. 42 of them stopped inside their own conference style.
- **ACL documents:** they lost their body after `acl.sty`.
- **Fix:** #19573 fixes both; the 42 render again.
- **A273:** the 43rd stop has a different cause. Its archive has no style of its own, and it stopped the same way before #18131.

The 42 documents' numbers here are the regression's, so the next baseline should come after #19573.
