// The LaTeX editor's group and its absolute ceiling, shared by the site asset budget (scripts/site-asset-budget.mjs,
// its check 4, run where the builds are) and CI (scripts/test-latex-group-budget.mjs, in web-artifacts on the DEV
// build that job makes), so the one cap is measured the one way in both.
// The group: every dist/ file named sagebrush-latex* in a DEV build, except the lazy chunks (each fetched only on its
// own use, each with a line of its own in the budget). Its JS is measured raw and as the sum of each file's own gzip
// (Node's zlib, level 9).
import { readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";

export const LATEX_LAZY = {
  COMMENTS: "dist/sagebrush-latex-comments.js",
  COMMENTS_DOC: "dist/sagebrush-latex-comments-doc.js",
  AGENT: "dist/sagebrush-latex-agent.js",
  TOOLS: "dist/sagebrush-latex-tools.js",
  PRESENT: "dist/sagebrush-latex-present.js",
  DOC: "dist/sagebrush-latex-doc.js",
  BEAMER: "dist/sagebrush-latex-beamer.js",
  PYTHONTEX: "dist/sagebrush-latex-pythontex.js",
  BIB: "dist/sagebrush-latex-bib.js",
  RUN: "dist/sagebrush-latex-run.js",
  INTERACT: "dist/sagebrush-latex-interact.js",
  VIEW: "dist/sagebrush-latex-view.js",
  SHARE: "dist/sagebrush-latex-share.js",
  HL: "dist/sagebrush-latex-hl.js",
};
// (232 KiB / 78 KiB: 2026-11-03, for the open editor following a change made elsewhere;
//  224 KiB / 76 KiB: 2026-11-02, for the Beamer track (LaTeX and beamer the top
//  priority; the group is fetched only when a .tex is opened, so the first page load is unaffected): each PR reports
//  its delta, and what can be a lazy chunk of its own stays out of the group; was 192 / 64
//  (2026-10-29, the ten examples and the embeddable editor), 180 / 60 before)
// (235 KiB / 79.5 KiB: Nov 4, limits raised to support functionality, under control, justified and iterative, for the
//  LaTeX fidelity queue: beamer's early fetch, beamer's furniture, and the silent gaps, saved boxes, counters and references
//  (cleveref's formatting kept here, as current papers use it): about 239.3K / 80,623 after all five, about 1.3K / 785 B
//  left. The next time the group nears its cap, the answer is a lazy split, not another raise)
// (236 KiB raw: Nov 10 2026, for PythonTeX's first step, once: its source pass must stay eager (the
//  code items it finds, their occurrence ids and where each was read, what Run, check and the CLI use) and so must its
//  no-result display (the items' chips and texts); everything used only to read results back is the PYTHONTEX chunk.
//  Measured 241,385 / 80,477 after the split and the two agreed trims; gzip unchanged, under its cap)
// (241,778 raw: Nov 10, for the editor's changes (a slide's plot sized as in the PDF), a cap moved
//  by a PR is its landing measurement + 64: 241,714 measured on master 66675ccb with it)
// (241,943 raw: Nov 10, for the editor's three changes (the preview keeping its place on a Run:
//  its swap's anchoring, eager), a cap moved by a PR is its landing measurement + 64: 241,879 measured on master
//  a5484fc8 with it; 242,382: Nov 11, +117 for the jumps found with scroll anchoring off, as in Safari
//  (hidden groups take no room, a released piece keeps its height): 242,318 measured on master 43e64469, + 64)
// (244,388 raw / 81,635 gzip: Nov 11 2026, for Magma in LaTeX (\magma{}, magmablock, magmasilent), no chunk
//  of its own (a split cost the eager path more than it saved): measured + 64: 244,324 / 81,571 on master 29720004)
// (246,016 raw / 82,328 gzip: Nov 12, a Sage table() drawn as a table (the live Sage talk): 245,952 / 82,264
//  measured on master 0d492019 with it (+1,239 / +541 over 244,713 / 81,723), + 64. Before: 244,777 / 81,787, for where you were in a .tex,
//  the view kept and put back: its landing measurement on master e45ae971, + 64)
// (246,588 raw / 82,522 gzip: running code while presenting (S stops a Run; a value a Run didn't reach keeps its earlier
//  one, its title saying why), Nov 12, renewed after its review fixes: 246,524 / 82,458 measured on
//  master 4e69d8e4 with it (+572 / +194 over 245,952 / 82,264), + 64)
// (246,659 raw / 82,543 gzip: a shared talk on the share page (mountEditor given the author's results, its items and
//  a redraw), Nov 12: 246,595 / 82,479 measured on master 8431bd54 with it (+71 / +21), + 64)
// (246,769 raw / 82,596 gzip: the editor's File ▸ Share… (its text, and a save of it that refuses unless written, for the
//  page's Share dialog), Nov 12: 246,705 / 82,532 measured on master 831ff4eb with it (+110 / +53), + 64)
// (249,317 raw / 83,380 gzip: the LaTeX editor's bar in the notebook's colours and buttons, with its Share button, and
//  math typeset in the same step as its text, ruled Nov 13: 249,253 / 83,316 measured (bun 1.4.4, node 24.21.0), + 64)
// (249,795 raw / 83,533 gzip: an edit written before the page is left (a notebook, a board or another page opened from
//  it), Nov 17: 249,731 / 83,469 measured on master 9529624b with it (+478 / +153), + 64)
// (249,907 raw / 83,533 gzip: Nov 19 2026, the agent's bar in its own row under the LaTeX page's head (latex/page.ts),
//  never over the source or the preview; measured 249,843 / 83,532, + 64 raw; the gzip cap still holds it)
// (250,482 raw / 83,764 gzip: a SageTeX code argument read from the file as its own source text (\sage{}, \sageplot{},
//  \py{}, \magma{}: the engine's reader, in the worker), Nov 19, provisional until the exact-head CI packet: 250,418 /
//  83,700 measured on the shipped build (bun 1.4.4, node 24.21.0), master 8bf4b126 with it, and the same again on
//  master 6288dbcf; 249,786 / 83,499 with master's web/latex/engine/demo-machine.mjs in the same tree (+632 / +201), + 64)
// (250,059 raw / 83,654 gzip: Nov 19 2026, a reload of the tab keeps the agent (latex/page.ts: the reload record's scope,
//  and the agent module loaded for a tab that has one); measured 249,995 / 83,590 on master 25de21b2 with it, + 64)
// (250,691 raw / 83,855 gzip: Nov 19 2026, the two above together, a reload of the tab keeping the agent and SageTeX's
//  code arguments, measured on their merge (master e478921b): 250,627 / 83,791, + 64)
// (250,539 raw / 83,797 gzip: the two above together, the agent's bar in its own row and the SageTeX code argument,
//  measured on their merge (master 0c4267c5): 250,475 / 83,733 (bun 1.4.4, node 24.21.0), + 64)
// (252,349 raw / 84,230 gzip: the editor's Source | Both | PDF toggle, remembered for each file (the page module's code
//  and styles), Nov 19, provisional until the exact-head CI packet: 252,285 / 84,166 measured on the shipped build (bun
//  1.4.4, node 24.21.0), master e478921b with it; 250,418 / 83,700 with master's web/latex/page.ts and style.ts in the
//  same tree (+1,867 / +466), + 64)
// (252,558 raw / 84,333 gzip: Nov 19 2026, the LaTeX page's reload record (latex/page.ts) on master abc38965 with the view
//  toggle: 252,494 / 84,269 measured (bun 1.4.4, node 24.21.0), + 64)
// (252,759 raw / 84,398 gzip: Nov 19 2026, a reload record counted only on a reload, dropped unread otherwise (latex/page.ts),
//  master aadff4d0: 252,695 / 84,334 measured, + 64)
// (252,759 raw / 84,399 gzip: the editor embedded in the Agents page's pane (?embed=1: no bar of its own, no pairing,
//  the pane's may-close answered by the leave guard), Nov 19, provisional until the exact-head CI packet: 252,695 / 84,335
//  measured on the shipped build (bun 1.4.4, node 24.21.0), on the toggle's head; 252,285 / 84,166 without it (+410 /
//  +169, the page module's), + 64)
// (253,196 raw / 84,582 gzip: Nov 19 2026, the reload record on the LaTeX page with the editor's embedded mode, master
//  3c4319ba: 253,132 / 84,518 measured, + 64)
// (253,527 raw / 84,713 gzip: a .tex the agent made runs once by itself in the editor that shows it (the page module
//  asks the pairing over the site's channel), Nov 19, provisional until the exact-head CI packet: 253,463 / 84,649
//  measured on the shipped build (bun 1.4.4, node 24.21.0), on the embedded mode's head; 252,695 / 84,335 without it
//  (+768 / +314), + 64)
// (253,962 raw / 84,895 gzip: Nov 19 2026, the reload record on the LaTeX page with the run of a .tex the agent made,
//  master a3f1e30b: 253,898 / 84,831 measured, + 64)
// (254,169 raw / 84,955 gzip: Nov 20 2026, A5: the LaTeX page leaves another page's reconnect record alone and takes its
//  own on a navigation back as on a reload (latex/page.ts), measured on the shipped build of the head on master ddafeb50
//  with bun 1.4.4 and node 24.21.0: 254,105 / 84,891, + 64)
// (254,326 raw / 85,015 gzip: Nov 21 2026, a code item not run yet saying how to run it in the editor (the worker's
//  run flag and the hint): 254,262 / 84,951 measured on the shipped build of its merge with master 2e90b8b3, with bun
//  1.4.4 and node 24.21.0 (+157 / +60 over master's 254,105 / 84,891), + 64)
// (254,591 raw / 85,107 gzip: Nov 21 2026, a sageblock's code coloured in the preview (the page's hook for the lazy
//  highlighting chunk, and a Magma block's marker): 254,527 / 85,043 measured on the shipped build of its merge with
//  master 6fae0a88, with bun 1.4.4 and node 24.21.0 (+265 / +92 over master's 254,262 / 84,951), + 64)
// (254,814 raw / 85,192 gzip: Nov 21 2026, every way out of the LaTeX page by the hosting page's leaveTo, the edit
//  written first (leaveThen with or without the Navigation API, the home link's handler): 254,750 / 85,128 measured on
//  the shipped build of its merge with master 97da53af, with bun 1.4.4 and node 24.21.0, + 64)
// (252,517 raw / 84,516 gzip: Nov 21 2026, the editor's own list of examples gone (the gallery's panel the only one):
//  252,453 / 84,452 measured on the shipped build of its merge with master 68280840, with bun 1.4.4 and node 24.21.0,
//  + 64)
// (252,762 raw / 84,654 gzip: Nov 23 2026, the preview's watchdog not counting the page's own blocking (watchdog.ts):
//  252,698 / 84,590 measured on the shipped build of master 881d80a8 with it, with bun 1.4.4 and node 24.21.0, + 64)
// (255,748 raw / 85,629 gzip: Nov 24 2026, amsart's front matter (every author, the abstract after the title, the first
//  page's notes, the addresses at the end, \title[short] and \author[short]), a bibliography's label column as wide as its
//  widest label, a \cite note typeset: 255,684 / 85,565 measured on the shipped build of its merge with master bf92ce4f,
//  with bun 1.4.4 and node 24.21.0, + 64)
// (255,840 raw / 85,653 gzip: Nov 24 2026, a block that fits is never "too large", the size said the one over the limit
//  (web/latex/split.ts): 255,776 / 85,589 measured on the shipped build of its merge with master a1153559, with bun 1.4.4 and
//  node 24.21.0 (+92 / +24 over master's 255,684 / 85,565), + 64)
// (256,580 raw / 85,902 gzip: Nov 25 2026, amsthm's \qedhere (issue 1800), its symbol on its own row (KaTeX's tag):
//  256,516 / 85,838 measured on the shipped build of its merge with master c0066039, with bun 1.4.4 and node 24.21.0
//  (+740 / +249 over master's 255,776 / 85,589), + 64)
// (287,627 raw / 97,060 gzip: Nov 25 2026, TikZ pictures drawn in the preview (paths, styles,
//  transforms, \foreach: web/latex/engine/tikz.mjs, in the worker's bundle, with its bounds): 287,563 / 96,996 measured on the
//  shipped build of its merge with master 3655725a, with bun 1.4.4 and node 24.21.0 (+31,047 / +11,158 over master's
//  256,516 / 85,838), + 64)
// (289,970 raw / 97,826 gzip: Nov 25 2026, \bibliography reading the .bbl BibTeX made beside the .tex, and natbib's
//  numbers and sort&compress: 289,906 / 97,762 measured on the shipped build of its merge with master d4692ae4, with bun
//  1.4.4 and node 24.21.0 (+2,343 / +766 over master's 287,563 / 96,996), + 64)
// (291,697 raw / 98,473 gzip: Nov 25 2026, enumitem's label=, ref= and start= on a list: 291,633 / 98,409 measured on the
//  shipped build of its merge with master 46d3a16f, with bun 1.4.4 and node 24.21.0 (+1,727 / +647 over master's
//  289,906 / 97,762), + 64)
// (292,864 raw / 98,922 gzip: Nov 25 2026, an accent before a font command with its argument, unbraced ($\bar\mathbb F$),
//  braced before KaTeX: 292,800 / 98,858 measured on the shipped build of its merge with master 56958e3d, with bun 1.4.4 and
//  node 24.21.0 (+1,167 / +449 over master's 291,633 / 98,409), + 64)
// (293,229 raw / 99,054 gzip: Nov 25 2026, starred references read as such, \ref*{key} drawn without its link (natbib's
//  starred citations keep theirs): 293,165 / 98,990 measured on the shipped build of its merge with master bff44e83, with
//  bun 1.4.4 and node 24.21.0 (+365 / +132 over master's 292,800 / 98,858), + 64)
// (294,144 raw / 99,370 gzip: Nov 25 2026, latex check naming an \input file and its line for a problem found there (the
//  expander's file-line markers, the renderer's where()): 294,080 / 99,306 measured on the shipped build of its merge with
//  master fb8a65b0, with bun 1.4.4 and node 24.21.0 (+915 / +316 over master's 293,165 / 98,990), + 64)
// (294,217 raw / 99,416 gzip: Nov 25 2026, an element over PIECE_MAX split in turn (a theorem's long list, split.ts):
//  294,153 / 99,352 measured on the shipped build of its merge with master b0b02122, with bun 1.4.4 and node 24.21.0
//  (+73 / +46 over master's 294,080 / 99,306), + 64)
// (309,826 raw / 105,261 gzip: Nov 26 2026, TikZ nodes drawn in the preview (their text typeset by KaTeX, sized from its
//  layout tree; anchors, placement, labels, lines stopping at their borders), in the worker's bundle with the paths:
//  309,762 / 105,197 measured on the shipped build of its merge with master 20030715, with bun 1.4.4 and node 24.21.0
//  (+15,609 / +5,845 over master's 294,153 / 99,352), + 64)
// (310,653 raw / 105,614 gzip: Nov 26 2026, a render over the preview's 16 MiB shown up to there, whole chunks, and a
//  note where it stops, from its source line (split.ts's boundRender, the worker's caller): 310,589 / 105,550 measured
//  on the shipped build of its merge with master 1ed271fd, with bun 1.4.4 and node 24.21.0 (+827 / +353 over master's
//  309,762 / 105,197), + 64)
// (311,297 raw / 105,855 gzip: Nov 26 2026, \input and \include in a shared or GitHub view (mountEditor's inputs,
//  web/latex/component.ts): 311,233 / 105,791 measured on the shipped build of its merge with master 9063c669, with bun
//  1.4.4 and node 24.21.0 (+644 / +241 over master's 310,589 / 105,550), + 64)
// (311,401 raw / 105,893 gzip: Nov 27 2026, a sageblock whose last line is a plot shows it under its code (sagetex.mjs's
//  plotImg for a block): 311,337 / 105,829 measured on the shipped build of its merge with master 5963e768, with bun 1.4.4
//  and node 24.21.0 (+104 / +38 over master's 311,233 / 105,791), + 64)
// (311,503 raw / 105,941 gzip: Dec 2 2026, \\<return> and \\<tab> as control spaces in text, math and a citation's note:
//  311,439 / 105,877 measured on the shipped build of its merge with master (7c10b322), with bun 1.4.4 and node 24.21.0 (+102 /
//  +48 over master's 311,337 / 105,829), + 64)
// (313,887 raw / 106,768 gzip: Dec 2 2026, LaTeX's length registers met in the text show nothing, their assignments
//  (\\textwidth=10pt, glue, a register) read whole as TeX reads them, and a register given as an amount said: 313,823 /
//  106,704 measured on the shipped build of its merge with master (980b63b0), with bun 1.4.4 and node 24.21.0 (+2,486 / +875
//  over master's 311,337 / 105,829), + 64)
// (315,336 raw / 107,213 gzip: Dec 2 2026, and a \\dimen's assignment reading no glue, \\dimexpr and \\glueexpr read by
//  their grammar (said, as their \\relax is gone; nested at most EXPR_DEPTH), scaled and signed register amounts said,
//  \\the's register: 315,272 / 107,149 measured on the shipped build of its merge with master 908c769c, the same tools, + 64)
// (315,444 raw / 107,263 gzip: Dec 3 2026, the length registers (above) on the merge with master 0875d4b7, after
//  control return and tab: 315,380 / 107,199 measured on its shipped build, with bun 1.4.4 and node 24.21.0 (+3,941 /
//  +1,322 over master's 311,439 / 105,877), + 64)
// (313,386 raw / 106,615 gzip: Nov 27 2026, TikZ's plot (domain, samples, samples at, variable, smooth as pgf's curveto
//  handler, plot coordinates) and pgfmath's stray ), in the worker's bundle with the paths: 313,322 / 106,551 measured on
//  the shipped build of it on master 5963e768, with bun 1.4.4 and node 24.21.0 (+2,089 / +760 over master's 311,233 /
//  105,791), + 64)
// (314,080 raw / 106,944 gzip: Dec 2 2026, the plot after its review: TikZ's samples as \\foreach's "..." in TeX's fixed
//  point (for \\foreach too), samples at written in as text, the plot's own transform, + points in plot coordinates,
//  pgfmath's ^ left to right, braces grouping as TeX's in a point: 314,016 / 106,880 measured on the shipped build of its
//  merge with master (bdcdb9ce), with bun 1.4.4 and node 24.21.0 (+2,679 / +1,051 over master's 311,337 / 105,829), + 64)
// (315,039 raw / 107,288 gzip: Dec 2 2026, and a plot's variable shadowing an outer \\foreach's: 314,975 / 107,224
//  measured on the same merge, the same tools (+3,638 / +1,395 over master's 311,337 / 105,829), + 64)
// (315,390 raw / 107,427 gzip: Dec 2 2026, and a plot's variable= declaration read only in an option list (a node's
//  text "variable=\\t" replaced as any text): 315,326 / 107,363 measured on the same build, + 64)
// (315,574 raw / 107,503 gzip: Dec 2 2026, and a declaration read only from a path's or a plot's options, at their top
//  level: 315,510 / 107,439 measured on the same build, + 64)
// (315,715 raw / 107,553 gzip: Dec 3 2026, and "plot" in a value or text not an option list, an escaped brace not a
//  group: 315,651 / 107,489 measured on the same build, + 64)
// (319,880 raw / 108,957 gzip: Dec 4 2026, TikZ's plot (above) on the merge with master 20fa7425, after the length
//  registers: 319,816 / 108,893 measured on its shipped build, with bun 1.4.4 and node 24.21.0 (+4,436 / +1,694 over
//  master's 315,380 / 107,199), + 64)
// (314,212 raw / 106,910 gzip: Dec 2 2026, a .bib read when there is no .bbl (the expander asks for each \bibliography
//  name's .bib, inputs.ts gives the engine the .bbl the .bib chunk makes, the worker fetches that chunk; a \cite of a key
//  with no entry "?"), made for the keys the render cites (a second render when they differ) and versioned by its hash:
//  and the cited keys bounded (each once, the first past CITE_KEYS a problem, then every entry listed):
//  314,148 / 106,846 measured on the shipped build over master 0f42e0b8, with bun 1.4.4 and node 24.21.0 (+2,811 / +1,017
//  over master's 311,337 / 105,829), + 64)
// (314,786 raw / 107,117 gzip: Dec 3 2026, the .bib read (above) on the merge with master 0875d4b7, after control return
//  and tab, with \nocite{*} where it comes and a math operator's citations where it is used: 314,722 / 107,053 measured
//  on its shipped build, with bun 1.4.4 and node 24.21.0 (+3,283 / +1,176 over master's 311,439 / 105,877), + 64)
// (318,725 raw / 108,425 gzip: Dec 4 2026, the .bib read (above) on the merge with master 20fa7425, after the length
//  registers: 318,661 / 108,361 measured on its shipped build, with bun 1.4.4 and node 24.21.0 (+3,281 / +1,162 over
//  master's 315,380 / 107,199), + 64)
// (323,163 raw / 110,168 gzip: Dec 4 2026, the .bib read (above) on the merge with master after TikZ's plot (#2330):
//  323,099 / 110,104 measured on its shipped build, with bun 1.4.4 and node 24.21.0 (+3,283 / +1,211 over master's
//  319,816 / 108,893), + 64)
// (323,236 raw / 110,196 gzip: Dec 4 2026, acmart's and IEEEtran's title block with no date, as their \maketitle:
//  323,172 / 110,132 measured on the shipped build of its merge with master after #2308, with bun 1.4.4 and node
//  24.21.0 (+73 / +28 over master's 323,099 / 110,104), + 64)
// (326,312 raw / 111,555 gzip: Dec 7 2026, TikZ's plots, \foreach ranges and \the of a dimension rewritten clean-room
//  from TeX Live's output (bench/latex/cleanroom): 326,248 / 111,491 measured on its shipped build, with bun 1.4.4 and
//  node 24.21.0 (+3,065 / +1,364 over master 1cee5119's 323,183 / 110,127), + 64)
// (334,589 raw / 114,562 gzip: Dec 7 2026, the preview's last pass before the page (R0, the LaTeX preview's markup
//  checked once more as its own: safe-preview.ts with the rules it shares with the site's sanitizer, safe-markup.ts and
//  safe-svg-values.js; its caches bounded in what they hold), at both places the preview is put into the page, and the
//  preview's paint contained, with its review's fixes (multicols' columns and MathML's sizes kept, its caches holding
//  copies of their own; the page scrolling across inside its clip, released in print): 334,525 / 114,498 measured on
//  the shipped build at 4548a0ba plus that CSS, with bun 1.4.4 and node 24.21.0 (+11,353 / +4,366 over master's
//  323,172 / 110,132), + 64)
// (337,705 raw / 115,961 gzip: Dec 7 2026, R0 above on its merge with master 9e09a708, after the clean-room TikZ
//  (#5731): 337,641 / 115,897 measured on the shipped build (+11,342 / +4,371 over master's 326,299 / 111,526), + 64)
// (340,006 raw / 116,695 gzip: Dec 9 2026, beamer's columns as a talk writes them: [t], [T], [b], [c] read (the last
//  wins, the class's [t] the default), a column's own [pos] (inline blocks on one baseline) and overlay (its action), the short form \column<ov>[pos]{width} a group of
//  its own, widths as TeX reads them: 339,942 / 116,631 measured on the shipped build (+1,772 / +579 over master's
//  337,641 / 115,897), + 64)
// (341,721 raw / 117,319 gzip: Dec 9 2026, a switch mid-paragraph styling the text after it only (each run's style kept
//  as it was), a box's or span's text sized once (a table's cells, \mbox, \fbox, \alert and the rest), and tabularx's width shared by its X columns: 341,657 / 117,255 measured on the shipped build over master
//  13f932ee, + 64 (the cap before: 337,705 / 115,961))
// (337,859 raw / 116,067 gzip: Dec 10 2026, a control sequence KaTeX doesn't know in math said at its line (#5907, render.mjs's
//  texMath naming it from a render with throwOnError): 337,795 / 116,003 measured on the shipped build over master 40059c08's
//  337,641 / 115,897 (+154 / +106), with bun 1.4.4 and node 24.21.0, + 64)
// (338,612 raw / 116,367 gzip: Dec 11 2026, #5907's review: every unknown command of a formula said at its own line, under
//  a cap of its own: 338,548 / 116,303 measured on the shipped build (+753 / +300 over 337,795 / 116,003), + 64)
// (340,913 raw / 117,118 gzip: Dec 11 2026, #5907 merged with master 70219179 (beamer's columns above): 340,849 / 117,054
//  measured on the shipped build, with bun 1.4.4 and node 24.21.0, + 64)
// (342,419 raw / 117,634 gzip: Dec 13 2026, a control sequence KaTeX doesn't know in math said at its line (#10779) merged with master (its switches mid-paragraph and tabularx's width above): 342,355 / 117,570
//  measured on the shipped build, with bun 1.4.4 and node 24.21.0, + 64)
// (345,220 raw / 118,816 gzip: Dec 14 2026, a tabular's preamble and \\multicolumn as LaTeX2e's (#13122) on master: 345,156 / 118,752 measured on the shipped build of
//  its merge with master, + 64)
// (346,146 raw / 119,230 gzip: Dec 14 2026, a control sequence KaTeX doesn't know in math said at its line (#10779) merged with master (#13122's tabular preamble and \multicolumn above): 346,082 / 119,166
//  measured on the shipped build, with bun 1.4.4 and node 24.21.0, + 64)
// (348,416 raw / 119,633 gzip: Dec 14 2026, beamer's metropolis theme (#9143) on master: 348,352 / 119,569 measured on the shipped build of
//  its merge with master, + 64)
// (349,342 raw / 120,044 gzip: Dec 14 2026, a control sequence KaTeX doesn't know in math said at its line merged with master (beamer's metropolis theme above): 349,278 / 119,980
//  measured on the shipped build, with bun 1.4.4 and node 24.21.0, + 64)
export const LATEX_CAPS = { raw: 349342, gzip: 120044 };
export const gz = (b) => gzipSync(b, { level: 9 }).length;

// Each lazy chunk's own cap (raw, gzip), fetched only on its own use, so outside the group:
export const LATEX_LAZY_CAPS = {
  // (2026-10-29: comments in a lazy chunk of their own, so a document without comments never pays for them)
  COMMENTS: { label: "the LaTeX comments' chunk", raw: 16 * 1024, gzip: 6 * 1024 },
  // (a document's live comments: comments-doc.ts and the format's core, comments-core.mjs, fetched only when a .tex has
  //  a comments file or someone comments in it. 16 KiB gzip, was 14: Oct 31, for the shared pass
  //  in the comments' core, measured 35,707 / 14,289 at master 7ff6d103 -> 39,564 / 15,774 at its head; it holds only
  //  with the pass's measured benefit on VM3)
  //  41,864 / 16,405: Dec 10, audit B1312's fixes in the core (a write's own registers checked before it is called
  //  saved, the pairs found from the suffix's side, a long span found by its tail, the merge's unknown fields and one
  //  message order): 41,800 / 16,341 measured on the shipped build, + 64; lazy)
  COMMENTS_DOC: { label: "the LaTeX document comments' chunk", raw: 41864, gzip: 16405 },
  // (the agent pairing: web/workspace/agent-ui.ts, the shared module, through web/latex/agent.ts, fetched only to connect
  //  an agent (the Agent button, a ?pair= link, a remembered one). 44 KiB / 15.5 KiB: 2026-11-04, for the
  //  pairing's growth (30.3K -> 43.6K); split notebook-edit and reload/restore behind options with the git-proto
  //  pairing work, then return to 40/14)
  // (45,952 / 16,000: Nov 10 2026 (from 44 / 15.5 KiB): the grant's id, notebook.edit's
  //  hold and the Everything default, which every page's pairing carries; measured 45,870 / 15,879, master 44,935 / 15,593)
  // (47,645 / 16,403: Nov 10 2026 (sha256 21d3849d…): the grant's "May run code" UI and
  //  state every page's pairing carries, its run verbs' hook; measured 47,581 / 16,339 + 64. No run's execution, result,
  //  snapshot or output code may enter this chunk: those are run-holder.ts's and the run chunk's, the notebook page's only)
  // (47,904 / 16,470: renewed for the branch history's three verbs, which every page's pairing routes to the page
  //  that offers branches: their checks and runs are in that page's own module (git-verbs.ts), only their route and a commit's count here.
  //  Its growth measured on the same toolchain, master 5ca91ad8 -> the branch history's head: 47,606 -> 47,865 raw (+259), 16,621 ->
  //  16,688 gzip (+67), added to the cap as it was)
  // (49,666 / 16,943: renewed for Chat here, whose link hooks every page's pairing carries (a socket, agent.ready, the
  //  reply's place and answer, Revoke as the link's drain), the leg itself being the Agents page's own; measured in CI at
  //  97f13a7b (run 43173133995): 49,602 / 16,879, + 64)
  // (50,581 / 17,299: Nov 18 2026, for what an agent creates, which every page's pairing carries: the created record,
  //  told to the page only from its current pairing, and the bar's Open for it (the notebook page opens it in place); the
  //  handover of a bare link stays out of this chunk (pair-handoff.ts, the board and notebook pages' only). Measured
  //  locally on the toolchain CI pins, with the board page's forward merged too: 50,517 / 17,235, + 64)
  // (50,816 / 17,368: Nov 18 2026, for the one check a page asks before a notebook an agent created runs by itself
  //  (AgentPairing.mayRunCreated: the creation's own grant still in force, with May run code and Everything); the run
  //  itself is the notebook page's. Measured locally with the board page's forward merged: 50,752 / 17,304, + 64)
  // (51,193 / 17,561: Nov 19 2026, for workspace_create's description of a notebook's language, mode (python, sage,
  //  matlab or magma, an example each), which the pairing's compiled schema carries. Measured in CI at 1055da1d (run
  //  44462639042): 51,129 / 17,497, + 64)
  // (51,283 / 17,591: Nov 19 2026, a reload record that doesn't prove a reload of its own tab discarded, said as not a
  //  reload (agent-ui.ts). Measured on master 25de21b2 with it: 51,219 / 17,527, + 64)
  // (51,671 / 17,686: Nov 19 2026, for Connect's one field: the agent's link pasted, or its code and port, read by
  //  readConnect, and a code alone told to ask for the link (agent-ui.ts). Measured locally on the toolchain CI pins on
  //  master 35e6a6d0 with this change: 51,607 / 17,622, + 64)
  // (52,033 / 17,878: the two above together, Connect's one field and the languages' description, measured on their
  //  merge (master 25de21b2): 51,969 / 17,814, + 64)
  // (52,123 / 17,908: the reload record above with Connect's one field, measured on their merge (master 0c4267c5):
  //  52,059 / 17,844, + 64)
  // (53,214 / 18,327: Nov 19 2026, the agent's bar docked in the page's own row for it ([data-sbag-slot]), placed again
  //  as the page changes what it shows. Measured locally on the toolchain CI pins on master 25de21b2 with the one-link
  //  change merged: 53,150 / 18,263, + 64)
  // (53,304 / 18,358: Nov 19 2026, the reload record's handling with the agent's bar docked, master 4bcbb434: 53,240 /
  //  18,294 measured, + 64)
  // (53,797 / 18,488: Nov 19 2026, for the bar's offer of a board an agent made ("<agent> made <name> · Open", Open
  //  in a tab of its own, where its code runs), which every page's pairing carries. Measured locally on the toolchain
  //  CI pins, merged with master 4bcbb434 (whose 53,150 / 18,263 it reproduces): 53,733 / 18,424, + 64)
  // (53,887 / 18,520: Nov 19 2026, the reload record's handling on master aadff4d0: 53,823 / 18,456 measured, + 64)
  // (54,145 / 18,691: Nov 19 2026, an answer's entry with its page's address (url, entry-url.ts with
  //  the code page's languages), for the agent to give the person a link. Measured on master 4bcbb434 with it:
  //  54,081 / 18,627, + 64)
  // (54,729 / 18,864: the two above together, the bar's offer of a board an agent made and an answer's entry with its
  //  page's address, measured on their merge (master 3fbaf351): 54,665 / 18,800 (bun 1.4.4, node 24.21.0), + 64)
  // (54,819 / 18,896: Nov 19 2026, the reload record's handling on master 3c4319ba: 54,755 / 18,832 measured, + 64)
  // (54,811 / 18,846: a .tex the agent made runs once by itself in the editor that shows it, the pairing's answer over
  //  the site's channel (agent-pair.ts, agent-made-tex.ts), Nov 19, provisional until the exact-head CI packet: 54,747 /
  //  18,782 measured on the shipped build (bun 1.4.4, node 24.21.0) with master 6614eb38 merged (the agent's bar's row
  //  among it); + 64)
  // (55,409 / 19,025: the two above together, the bar's offer of a board an agent made and a .tex it made running by
  //  itself, measured on their merge (with the embedded mode on master f8b9e013): 55,345 / 18,961 (bun 1.4.4, node
  //  24.21.0), + 64)
  // (56,341 / 19,371: an answer's entry with its page's address and a .tex the agent made running by itself together,
  //  measured on their merge (master 3c4319ba): 56,277 / 19,307 (bun 1.4.4, node 24.21.0), + 64)
  // (56,431 / 19,403: Nov 19 2026, the reload record's handling on master a3f1e30b: 56,367 / 19,339 measured, + 64)
  // (56,961 / 19,577: Nov 20 2026, run.context: a run verb's call carries its chat and turn (agent-pair.ts), measured on the shipped build of the head merged with master d5c49e20: 56,897 / 19,513, + 64)
  // (57,103 / 19,637: Nov 20 2026, chat.resume: the hello's and agent.ready's log instance (agent-pair.ts), measured on the shipped build on master c25e7247: 57,039 / 19,573, + 64)
  // (57,359 / 19,697: Nov 20 2026, edit.turn: a notebook edit carries its turn (agent-pair.ts), measured on the shipped build of the head merged with master 3fbfbcff (chat.resume in): 57,295 / 19,633, + 64)
  // (57,209 / 19,692: Nov 20 2026, a framed page leaves the tab's reload record alone (agent-ui.ts), measured on the shipped build of the head on master 005c7187: 57,145 / 19,628, + 64)
  // (57,465 / 19,751: Nov 20 2026, edit.turn and the framed page's reload record together, measured on the shipped build of the head merged with master 4eac951c: 57,401 / 19,687, + 64)
  // (57,557 / 19,786: Nov 20 2026, egress.turn: the pairing takes it from a hello and the Agents page offers it (agent-pair.ts, agent-ui.ts), measured on the shipped build of the head on master 889aca62: 57,493 / 19,722, + 64)
  // (62,408 / 21,455: Nov 20 2026, the agent's bar as a compact chip with its menu (keyboard, focus kept across updates,
  //  controls only for the pairing shown; agent-ui.ts), measured on the shipped build of the head on master 300519cb with
  //  bun 1.4.4 and node 24.21.0: 62,344 / 21,391, + 64)
  // (63,737 / 21,833: Nov 20 2026, A5 (reconnect): the Connect dialog offers Reconnect or remembered access first, a spent
  //  code said as spent, a same-tab return within 10 min reconnects, another page's record is left alone, and a ?pair= link drops the page's own
  //  (agent-ui.ts, agent-pair.ts), measured on the shipped build of the head on master ddafeb50 with bun 1.4.4 and node
  //  24.21.0: 63,673 / 21,769, + 64)
  // (63,833 / 21,862: Nov 21 2026, A5 review: the pagehide mark scoped to this page's own record, and the page-duration
  //  choice's words (agent-ui.ts, agent-pair.ts), measured on the shipped build of the head on master ddafeb50 with bun
  //  1.4.4 and node 24.21.0: 63,769 / 21,798, + 64)
  // (64,048 / 21,938: Nov 21 2026, Delegate's page requests: the pairing's own() hook that tasks-client.ts sends and
  //  hears through (agent-pair.ts; the client itself is outside this chunk), measured on the shipped build of the head on
  //  master 97da53af with bun 1.4.4 and node 24.21.0: 63,984 / 21,874, + 64; with "delegate.1" in FEATURES (the
  //  hello keeps it): 64,003 / 21,896, under it)
  // (64,345 / 22,064: Nov 21 2026, the Delegate switch (protocol §6.2: the grant's delegate, sent with every grant
  //  change, setDelegate, a kept grant stored without it; agent-pair.ts), measured on the shipped build of the head,
  //  on master c411fca4, bun 1.4.4 and node 24.21.0: 64,281 / 22,000, + 64)
  // (65,566 / 22,526: Nov 22 2026, A1 (#1546): the agent's access as an icon in the composer's footer row, its CSS (a
  //  masked shield and the footer rules) in the pairing's chunk (agent-ui.ts), measured on the shipped build of the head
  //  on master e4c0b8c0 with bun 1.4.4 and node 24.21.0: 65,502 / 22,462, + 64)
  // (68,867 / 23,606: Nov 25 2026, image reads: a raster image's read as an image for an agent that takes one, by its
  //  bytes (isRaster, imageOut, agent-pair.ts), measured on the shipped build of the head merged with master 5fb549fa
  //  with bun 1.4.4 and node 24.21.0: 68,803 / 23,542, + 64)
  // (70,904 / 24,149: 2026-11-27: durable local grant cleanup and superseded reconnect ownership; CI eb19a26c
  //  70840/24085 +64 (#2346; web-artifacts, the shipped build of the head merged with master 2a6ef128, bun 1.4.4))
  // (71,735 / 24,521: Nov 28 2026, notebook images (#1962) merged with master: image-store.ts's helpers and its
  //  owner-folder check, which this chunk carries; measured by CI on the shipped build of the merge 1e35108e (bun 1.4.4):
  //  71,671 / 24,457, + 64; to be read again on the build where the workspace loads the image store lazily)
  // (71,819 / 24,544: Dec 4 2026, board pictures as workspace files (#1964) merged with master f3dfe3e5: the board-pictures
  //  helpers the agent pairing's copy carries; measured on a fresh build of the merge with bun 1.4.4 and node 24.21.0:
  //  71,755 / 24,480, + 64)
  AGENT: { label: "the LaTeX agent pairing's chunk", raw: 71819, gzip: 24544 },
  // (the agent tools' work: web/latex/tools.ts, latex_check's report and latex_render's pictures, on an agent's first call)
  // (16,546 / 6,950: Nov 11 2026: latex_build's own code (build.ts, the
  //  engine driven from a snapshot, and the pages' fit) here, out of the eager group, its shared rules handed in by the
  //  page module rather than bundled again; measured 16,482 / 6,886 on master 4d4225f9, + 64. Was 16 / 6 KiB)
  // (17,335 / 7,231: renewed at the landing merge on master 14279164: 16,494 / 6,881 before it -> 17,271 / 7,167 after,
  //  +777 / +286 inherited from a shared check's and the tools' changes, none of it that change's own code; + 64)
  // (17,758 / 7,432: Nov 25 2026, latex_check naming a problem's \input file (check.ts's inputFileName): 17,694 / 7,368
  //  measured on master 6e3a0f71 with it, + 64)
  // (17,874 / 7,471: Nov 26 2026, latex_check's message for a document past the preview's 16 MiB (check.ts's
  //  "toolong"): 17,810 / 7,407 measured on master 20030715 with it, + 64)
  // (18,035 / 7,547: Dec 2 2026, latex_check's message for a length assigned by \\dimexpr or \\glueexpr ("lengthexpr"):
  //  17,971 / 7,483 measured on master 908c769c with it, + 64)
  // (18,018 / 7,546: Dec 2 2026, latex_check's message for citations past the preview's 4,096 different keys ("cites"):
  //  17,954 / 7,482 measured over master 0f42e0b8 with it, + 64)
  // (18,228 / 7,640: Dec 4 2026, both messages, "cites" and "lengthexpr": 18,164 / 7,576 measured on the merge with
  //  master 20fa7425, + 64)
  // (18,359 / 7,685: Dec 10 2026, latex_check's message for a control sequence KaTeX doesn't know in math ("mathcommand",
  //  #5907): 18,295 / 7,621 measured over master 40059c08's 18,171 / 7,582, + 64)
  TOOLS: { label: "the LaTeX agent tools' chunk", raw: 18359, gzip: 7685 },
  // (the presenter: web/latex/present.ts with overlay.ts, fetched only when Present is pressed)
  PRESENT: { label: "the LaTeX presenter's chunk", raw: 16 * 1024, gzip: 6 * 1024 },
  // (a published document opened read only, doc.ts: fetched only for a /?tex-doc= link, the articles';
  //  2026-11-05: 3.5 / 1.75 KiB, about 340 / 165 B over its first build's 3,246 / 1,627, as the beamer chunk's margin)
  DOC: { label: "the LaTeX read-only document's chunk", raw: 3.5 * 1024, gzip: 1.75 * 1024 },
  // (beamer's frames, blocks and overlays: engine/beamer.mjs, the worker's, fetched when a document first needs it (the
  //  class beamer, or an overlay command). 2026-11-04: make room for beamer's page furniture by moving
  //  beamer's code out of the group, its own cap line; 8 KiB / 3 KiB: 3,161 / 1,426 moved, and the furniture to come.
  //  8 KiB / 3.5 KiB: Nov 4, beamer's furniture (6,107 / 2,681) plus
  //  the fixes its review required (7,566 / 3,312), about 7.6% room
  //  on each; lazy: no growth for other documents)
  //  12,371 / 5,125: Dec 9, the metropolis theme, \setbeamercolor, the title frame and standout frames (12,307 / 5,061
  //  measured, + 64; lazy: a document without slides never pays for it)
  BEAMER: { label: "the LaTeX beamer chunk", raw: 12371, gzip: 5125 },
  // (PythonTeX's results pass: engine/pythontex.mjs, the worker's, fetched only when a document has a PythonTeX result to
  //  read back (a valid or stale one), never for one that only has PythonTeX items (Nov 10:
  //  its own row, not in an existing chunk; 5 KiB / 2.25 KiB, the smallest rounded cap above its first build's 4,540 / 2,008; 4,799 / 2,153 with the stale fade's code; 4,892 / 2,191 with display states made afresh on a cache hit)
  PYTHONTEX: { label: "the LaTeX PythonTeX results chunk", raw: 5 * 1024, gzip: 2.25 * 1024 },
  // (a .bib's reading, web/latex/bib.ts: the worker's, fetched when a document has a .bib read and no .bbl; inputs.ts
  //  makes the .bbl from it. 8,147 / 3,368: Nov 26 2026, 8,083 / 3,304 measured on master 9063c669 with it (the same on its merge with master bd4a014f), + 64;
  //  10,130 / 3,781: Nov 27 2026, 10,066 / 3,717 measured with plain.bst's output machine (sentences and blocks, every type's order, the sort
  //  key by type: a BibTeX differential's 35 entries), + 64;
  //  12,461 / 4,536: Dec 2 2026, 12,397 / 4,472 measured over master 0f42e0b8 with plain's journal macros, crossref's
  //  min-crossrefs and formats, plain's sort key and the cited keys given by the render), + 64)
  // (12,558 / 4,611: Dec 3 2026, 12,494 / 4,547 measured on its merge with master with a crossref'd parent cited as
  //  listed and unclosed fields read in one pass, + 64)
  // (12,712 / 4,670: Dec 3 2026, 12,648 / 4,606 measured with \nocite{*} where it comes, + 64)
  // (13,818 / 5,601: Dec 7 2026, 13,754 / 5,537 measured on the merge with master, with the plain style rewritten
  //  clean-room from TeX Live's output (bench/latex/cleanroom) and the review's fixes, + 64)
  BIB: { label: "the LaTeX .bib chunk", raw: 13818, gzip: 5601 },
  // (Run's code: web/latex/run-core.mjs, fetched on the first Run (first-use code: the editor opens without it). Out of
  //  the group so save-as-you-type (eager by nature) fits under the group's cap without a raise (Nov 7:
  //  a lazy split, not a raise). 12 KiB / 5.25 KiB: Nov 7, on 11,330 / 4,804 measured at master
  //  59d5ec95, about 8% / 12% room. 15.5 KiB / 6.5 KiB: Nov 7, for the record of what a
  //  Run imported, its own Run growth): 14,552 / 6,066 measured at that change's head 9759eac5 (master fd24862b merged),
  //  +1,320 / +590, about 9.1% / 9.7% room)
  //  17 KiB / 7 KiB: Nov 8, the session script's @interact capture
  //  (its check in the interact chunk, not here): 16,802 / 6,705 measured on that change's head 30efd744, +2,250 / +613
  //  17,965 / 7,272: Nov 11 (Magma in LaTeX, the session script's Magma part): measured + 64,
  //  17,901 / 7,208 on master 29720004)
  //  18,672 / 7,574: Nov 12, renewed after its review fixes (running code while presenting: the
  //  Run keeps a value it didn't reach, each occurrence its own, with why): measured + 64, 18,608 / 7,510 on master
  //  4e69d8e4 (+707 / +304 over 17,901 / 7,206)
  //  19,465 / 7,779: Nov 12 (a shared talk's Run on the share page: a session given the share's
  //  files and ended at once, a Run kept in the page, the run half shared with the editor's): measured + 64, 19,401 /
  //  7,715 on master 8431bd54 (+793 / +205 over 18,608 / 7,510); renewed after its review fixes (a session ended for
  //  good at every step, a Run admitted again just before its script): 19,580 / 7,748 measured on master 9534e419, + 64
  // (20,122 / 7,934: Nov 27 2026, a sageblock whose last line is a plot (the session script's cell mode and its display hook
  //  collected): 20,058 / 7,870 (+478 / +123 over master's 19,580 / 7,747) measured on its merge with master 5963e768, + 64)
  RUN: { label: "the LaTeX Run chunk", raw: 20122, gzip: 7934 },
  // (@interact, a Sagebrush extension (Nov 8): interact.ts, a Run's interacts checked and the preview's drawn,
  //  fetched only once a Run or a preview has one; a lazy split (Nov 8: the eager
  //  group near its cap); 5 KiB / 2.5 KiB: the measured 4,555 / 2,080 with modest room (the
  //  live widgets to come justify their own measured change). 9 KiB / 3.75 KiB: the live widgets (a change runs the
  //  function again in the Run's session), 8,413 / 3,332 measured
  // (9,453 / 3,805: a labels slider's label kept for a value put back, Nov 12: 9,389 / 3,741 measured
  //  on master 0d492019 with it, + 64; before, 9 KiB / 3.75 KiB)
  // (9,687 / 3,931: Dec 3 2026, R0: a live interact's output kept as whole pieces, never cut through a tag (keepOuts):
  //  9,623 / 3,867 measured on master 7fda3a5e with it, + 64)
  INTERACT: { label: "the LaTeX interact chunk", raw: 9687, gzip: 3931 },
  // (where you were in a .tex (design/view-state.md): view.ts with view-state.ts, fetched as a file opens; a lazy
  //  split, Nov 10 (the eager group at its cap): 3,314 / 1,608 measured on master a5484fc8,
  //  + 64 B each)
  VIEW: { label: "the LaTeX view chunk", raw: 3378, gzip: 1672 },
  // (a shared talk's view, loaded by the share page by URL for a .tex only (Nov 12): its
  //  measurement + 64, 3,688 / 1,957 on master 8431bd54)
  // (and its raw cap renewed Nov 13 with the editor's bar and math timing: 3,789 measured + 64; its gzip, 1,976, within)
  // (4,166 / 2,156: Nov 26 2026, a GitHub repository's files mounted for a talk's Run (mountIn: the /<repo>/ root taken
  //  off, a git blob id taken as a SHA-256 is): 4,102 / 2,092 measured on master 30c8705d with it, + 64)
  // (4,473 / 2,270: Nov 26 2026, \input and \include read from the share's files, the .tex's folder only (share.ts's
  //  inputIn and read): 4,409 / 2,206 measured on its merge with master 9063c669, + 64)
  SHARE: { label: "the LaTeX shared talk's chunk", raw: 4473, gzip: 2270 },
  // (the preview's code blocks coloured (hl.ts with the notebook's highlight.js), fetched once a preview has one: a lazy
  //  chunk, Nov 10: 4,410 / 2,355 measured on master e0b7306c,
  //  + 64 B each)
  HL: { label: "the LaTeX highlighting chunk", raw: 4474, gzip: 2419 },
};

/** Each lazy chunk of `files`, measured against its own cap; one not in this tree: present false (and not ok). */
export function latexLazy(files) {
  return Object.entries(LATEX_LAZY_CAPS).map(([key, cap]) => {
    const name = LATEX_LAZY[key], p = files.get(name);
    if (!p) return { key, name, label: cap.label, cap, present: false, ok: false };
    const b = readFileSync(p), raw = b.length, gzip = gz(b);
    return { key, name, label: cap.label, cap, present: true, raw, gzip, ok: raw <= cap.raw && gzip <= cap.gzip };
  });
}

/** The group of `files` (a DEV tree's files: its path under web/, as "dist/...", to the file on disk), measured. */
export function latexGroup(files) {
  const lazy = new Set(Object.values(LATEX_LAZY));
  const group = [...files.keys()].filter((n) => n.startsWith("dist/") && /(^|\/)sagebrush-latex/.test(n) && !lazy.has(n));
  const js = group.filter((n) => n.endsWith(".js")), css = group.filter((n) => n.endsWith(".css"));
  const raw = js.reduce((s, n) => s + statSync(files.get(n)).size, 0), gzip = js.reduce((s, n) => s + gz(readFileSync(files.get(n))), 0);
  return { group, js, css, raw, gzip, ok: js.length > 0 && raw <= LATEX_CAPS.raw && gzip <= LATEX_CAPS.gzip };
}
