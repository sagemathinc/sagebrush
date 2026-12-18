# The clean-room corpus

Expected outputs for rewriting three parts of the LaTeX preview without TeX Live's sources: TikZ smooth plots
(`web/latex/engine/tikz.mjs`), `\foreach` ranges with `...` (the same file), and BibTeX's plain style
(`web/latex/bib.ts`).

- `cases.mjs`: the inputs.
- `generate.mjs`: runs TeX Live on them and writes `expected/`: `tikz-plots.json` (each picture's paths as segments
  in pt, y up, from the picture's origin: latex, then dvisvgm), `foreach.json` (each list's values as `\foreach`
  wrote them), `bibtex/<group>.bbl` with its `.bib`, `bibtex.json` (the keys cited and BibTeX's warnings), and
  `versions.json`. Nothing in `expected/` is written by hand.
- `SPEC.md`: what the public manuals say, cited by section; where they are silent, the corpus decides.
- The tests against it: `web/latex/test-latex-cleanroom.mjs` (TikZ, `\foreach`, `\the` of a dimension) and
  `web/latex/test-latex-cleanroom-bib.mjs` (BibTeX).

    node bench/latex/cleanroom/generate.mjs     # needs latex, dvisvgm, bibtex
