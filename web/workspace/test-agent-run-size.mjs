// ci: checks.2 order=60 runner=bun
// The runs' chunk's size gate (chat plan PR 4a; the hardening review's binding ruling on packet r3, "Code placement and size
// gates"): the shipped web/dist/sagebrush-agent-run.js, as web/build.ts made it with CI's bun, never a synthetic bundle.
//   - its raw bytes and Node's gzip -9 bytes, each under its committed cap (the first reviewed measurement + 64), and
//     both under the absolute ceiling, 64 KiB raw / 24 KiB gzip;
//   - the same entry built again here with the same options gives the same bytes (deterministic), from exactly the
//     reviewed inputs (the census below): an unexpected or bare (package) input fails;
//   - lazy: the notebook page names it only for a dynamic import, never at first paint; the pairing chunk
//     (sagebrush-agent.js) carries none of it;
//   - site-only: the site serves the same bytes; the app has no copy (§6 refuses runs there).
// No edit of scripts/size-measure.mjs: this is its own gate, not an epoch reset.
//   bun web/build.ts && bun web/workspace/test-agent-run-size.mjs
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { readPage } from "../../scripts/notebook-page.mjs";
import { latexModeName, expectsLatex } from "../latex/build-mode.mjs";

const CEILING_RAW = 64 * 1024, CEILING_GZIP = 24 * 1024;
// (the committed caps: the first reviewed measurement plus 64 bytes each, the hardening review's rule)
// (measured at r3 (r2's reviews: the startup deadline, the documents' permission changes, the queue's count and
//  metadata) on master 733c626a, bun 1.4.4 / node 24.21.0: 17,021 B raw, 6,882 B gzip -9; r2's were 16,372 / 6,653 with
//  caps 16,436 / 6,717, r1's 14,560 / 6,074 with caps 14,624 / 6,138)
// (r7, the fit as a function of its own (fitCells, tested at its boundary), on master 2b09667c: 17,413 / 7,005, caps
//  17,477 / 7,069; r6's were 17,348 / 6,978 with caps 17,412 / 7,042)
// (PR 4b, latex_build's orchestration added (the hardening review's Q1: here, with the LaTeX chunks it uses), on master 4d5e8600:
//  21,770 / 8,540; after the review's fixes (the report fitted within the result, its final check and its last fallback): 23,171 / 9,031)
// (the review page's run note: a finished run in a branch notes its target's blob id (the canonical bytes under the
//  branch's canon, from the run's own snapshot) and wakes the branch's subscribers: 23,171 / 9,031 -> 25,150 / 9,659
//  (+1,979 / +628), measured by CI (bun 1.4.4, Node 24.21.0's gzip -9) on the head merged with master 48f0b854; + 64)
// (an agent's run of the notebook open on its page, in that notebook (runInPage): 25,150 / 9,659 -> 27,846 / 10,446,
//  measured by CI on the shipped build, the head merged with master 79d8ac8a; + 64)
// (28,377 / 10,626: Nov 20 2026, a page's run_notebook handed to today's run when the page takes it and then can't
//  (PageRun.inputs()'s "fallback"), master 595eb958: 28,313 / 10,562 measured on the shipped build, + 64)
// (28,504 / 10,692: Dec 14 2026, reactive notebooks numbered by position (run-verbs.ts reports each code cell's n and
//  maps ids to numbers), PR #15106: 28,440 / 10,628 measured by CI on the shipped build at 66bf9034 (+127 / +66 over
//  28,313 / 10,562), + 64)
const CAP_RAW = 28504, CAP_GZIP = 10692;
// (latex_build's first use: this chunk and the three LaTeX chunks it fetches (the page module, its tools, Run's code),
//  together, so that moving code between them can't hide growth (the hardening review's Q1 aggregate cap: the landing measurement
//  + 64 each), measured on master 4d4225f9 after the review's fixes: 23,171 + 88,703 + 16,494 + 17,241 = 145,609 raw,
//  9,031 + 30,596 + 6,881 + 7,049 = 53,557 gzip -9)
const LATEX_FIRST_USE = ["sagebrush-agent-run.js", "sagebrush-latex.js", "sagebrush-latex-tools.js", "sagebrush-latex-run.js"];
// (renewed at the landing merge on master 14279164: 145,609 / 53,557 before it -> 147,165 / 54,078 after, +1,556 / +521:
//  inherited from the base's move, #1018 growing the tools chunk +777 / +286, the page module +77 / +57 and Run's chunk
//  +660 / +159; this PR's own +42 / +19, the run chunk's overlay check; + 64)
// (renewed on master e45ae971 for the kept LaTeX view: 147,165 / 54,078 -> 147,506 / 54,193, +341 / +115, the view's
//  eager glue in the page module; + 64)
// (renewed for the review page's run note, in this chunk alone: 147,506 / 54,193 -> 149,443 / 54,802, +1,937 / +609,
//  measured by CI on the head merged with master 48f0b854; + 64)
// (renewed for running code while presenting, the hardening review, Nov 12, after its review fixes: 149,443 / 54,803 -> 150,267 /
//  55,145, +824 / +342, the Run chunk's kept values and the page's stop while presenting, measured on master 4e69d8e4; + 64)
// (renewed for a shared talk's Run on the share page, the hardening review, Nov 12: 150,267 / 55,145 -> 151,131 / 55,371, +864 /
//  +226, Run's chunk +793 / +205 and the page module's +71 / +21, measured on master 8431bd54; + 64; renewed after its
//  review fixes: 151,310 / 55,404, Run's chunk +179 / +33 more, measured on master 9534e419; + 64)
// (renewed for the editor's File ▸ Share…, the hardening review, Nov 12: 151,310 / 55,404 -> 151,420 / 55,457, +110 / +53, the
//  page module's, measured on master 831ff4eb; + 64)
// (renewed for the editor's bar in the notebook's colours, with its Sagebrush name, Share and the File caret, and math
//  typeset in the same step as its text: 151,420 / 55,457 -> 153,968 / 56,242, +2,548 / +785, the page module's, measured
//  by CI on the shipped build, the head merged with master 4176831e; + 64)
// (renewed for an edit written before the LaTeX page is left, the hardening review, Nov 17: 153,968 / 56,242 -> 154,446 / 56,395,
//  +478 / +153, the page module's (91,967 / 31,667 -> 92,445 / 31,820), measured on the shipped build, master 79dccfff;
//  + 64)
// (154,774 / 56,580: Nov 19 2026, a reload record that doesn't prove a reload of its own tab discarded, said as not a
//  reload, and the LaTeX page loading its agent chunk when a reload record is there (latex/page.ts, agent-ui.ts):
//  154,710 / 56,516 measured on the shipped build, master 0c4267c5 with it, + 64)
// (154,622 raw: Nov 19 2026, the agent's bar's row under the LaTeX page's head and strip (latex/page.ts): measured 154,558
//  with it, + 64; the gzip cap holds it: 56,458)
// (renewed for the LaTeX editor's Source | Both | PDF toggle, Nov 19, provisional until the exact-head CI packet: 154,501 /
//  56,425 -> 156,368 / 56,891, +1,867 / +466, the page module's (92,500 / 31,850 -> 94,367 / 32,316), measured on the
//  shipped build, master 25de21b2; + 64)
// (156,641 / 57,058: Nov 19 2026, the reload record on the LaTeX page (latex/page.ts, agent-ui.ts) with the view toggle,
//  master abc38965: 156,577 / 56,994 measured on the shipped build, + 64)
// (renewed for an agent's run of the notebook open on its page, in this chunk: 156,368 / 56,891 -> 159,064 / 57,678,
//  +2,696 / +787, this chunk's alone, measured on the shipped build with bun 1.4.4, master abc38965 merged; + 64)
// (159,538 / 57,910: Nov 19 2026, the reload record on the LaTeX page, counted only on a reload, master aadff4d0: 159,474 /
//  57,846 measured on the shipped build, + 64)
// (renewed for the LaTeX editor embedded in the Agents page's pane, Nov 19, provisional until the exact-head CI packet:
//  156,368 / 56,891 -> 156,778 / 57,060, +410 / +169, the page module's (94,367 / 32,316 -> 94,777 / 32,485), measured on
//  the shipped build, on the toggle's head; + 64)
// (the two above together, the agent's run of the open notebook and the LaTeX editor embedded in the pane, measured on
//  their merge (master f8b9e013): 159,537 / 57,867 on the shipped build (bun 1.4.4, node 24.21.0); + 64)
// (159,975 / 58,094: Nov 19 2026, the reload record on the LaTeX page with the editor's embedded mode, master 3c4319ba:
//  159,911 / 58,030 measured on the shipped build, + 64)
// (renewed for a .tex the agent made running once by itself in the editor, Nov 19, provisional until the exact-head CI
//  packet: 156,778 / 57,060 -> 157,546 / 57,374, +768 / +314, the page module's (94,777 / 32,485 -> 95,545 / 32,799),
//  measured on the shipped build, on the embedded mode's head; + 64)
// (and with a .tex the agent made running by itself, measured on that merge (the embedded mode on master f8b9e013):
//  160,303 / 58,187 on the shipped build; + 64)
// (160,741 / 58,407: Nov 19 2026, the reload record on the LaTeX page with the run of a .tex the agent made, master
//  a3f1e30b: 160,677 / 58,343 measured on the shipped build, + 64)
// (161,208 / 58,523: Nov 20 2026, a page's run_notebook handed to today's run when the page takes it and then can't
//  (PageRun.inputs()'s "fallback", run-verbs.ts, in the run's chunk), master 595eb958: 161,144 / 58,459 measured on the
//  shipped build, + 64)
// (161,425 / 58,588: Nov 20 2026, A5 (reconnect): the pagehide mark scoped to its page's record and the page-duration
//  choice's words, in the pairing chunk the LaTeX page module carries (agent-ui.ts, agent-pair.ts), merged with master
//  7b77c654: 161,361 / 58,524 measured on the shipped build (bun 1.4.4, node 24.21.0), + 64)
// (161,703 / 58,685: Nov 21 2026, a sageblock's code coloured in the LaTeX preview (the page module's hook for the lazy
//  highlighting chunk; the engine's Magma marker), on its merge with master 6fae0a88: 161,639 / 58,621 measured on the
//  shipped build (bun 1.4.4, node 24.21.0), + 64)
// (161,926 / 58,770: Nov 21 2026, every way out of the LaTeX page by the hosting page's leaveTo (the page module's
//  leaveThen and home link), on its merge with master 97da53af: 161,862 / 58,706 measured on the shipped build (bun
//  1.4.4, node 24.21.0), + 64)
// (161,779 / 58,956: Nov 27 2026, a sageblock whose last line is a plot (the Run chunk's cell mode and display hook):
//  161,715 / 58,892 measured by CI on the shipped build of its merge with master 5963e768 (+478 / +123 over master's
//  161,237 / 58,769), + 64)
// (161,940 / 59,032: Dec 2 2026, latex_check's message for a length assigned by \\dimexpr or \\glueexpr: 161,876 / 58,968
//  measured on the shipped build of its merge with master 908c769c (+161 / +76 over 161,715 / 58,892), + 64)
// (161,667 / 58,992: Nov 27 2026, a .bib read when there is no .bbl: the expander's request for each \bibliography
//  name's .bib, the inputs' .bib lookup and the "?" mark, in the page module and the worker (the .bib's own reading is its
//  lazy chunk, outside this aggregate): 161,603 / 58,928 measured by CI on the shipped build of its merge with master
//  bd4a014f (+366 / +159 over master's 161,237 / 58,769), + 64)
// (162,391 / 59,227: Dec 2 2026, the .bib read above, its .bbl made for the keys the render cites (the render's cited
//  keys, bounded, a second render when they differ, the inputs' version with the .bbl's hash): 162,327 / 59,163 measured
//  on the shipped build over master 0f42e0b8 (+612 / +271 over master's 161,715 / 58,892), + 64)
// (162,601 / 59,321: Dec 4 2026, the .bib read above on the merge with master 20fa7425, after the length registers:
//  162,537 / 59,257 measured on its shipped build (+661 / +289 over master's 161,876 / 58,968), + 64)
// (173,961 / 63,693: Dec 7 2026, the LaTeX preview's last pass before the page (R0, safe-preview.ts and the rules it
//  shares with the site's sanitizer, its caches bounded and holding copies of their own) and its paint contained, the
//  page scrolling across inside its clip, in the page module: 173,897 / 63,629 measured on the shipped build at 4548a0ba
//  plus that CSS (+11,360 / +4,372 over master's 162,537 / 59,257), + 64)
// (174,337 / 63,774: Dec 9 2026, beamer's columns as a talk writes them (a column's own alignment's CSS in the page's
//  styles): 174,273 / 63,710 measured on the shipped build at 2026-12-10's head (+376 / +81 over 173,897 / 63,629), + 64)
// (174,660 / 63,932: Dec 13 2026, #10125's LaTeX parser change on its merge with master 1c6d53d6: 174,596 / 63,868
//  measured on the shipped build (bun 1.4.5, node 24.21.0; +323 / +158 over 174,273 / 63,710), + 64)
// (176,236 / 64,164: Dec 9 2026, beamer's metropolis theme (its slides' styles in the page's): 176,172 / 64,100 measured
//  on the shipped build of its merge with master 7052dae8 (after #7878) + 64 (the cap before: 173,961 / 63,693))
// (176,559 / 64,323: Dec 14 2026, notebook HTML's integer attributes in safe-markup.ts merged with master (beamer's metropolis theme above): 176,495 / 64,259
//  measured on the shipped build, + 64)
// (174,467 / 63,818: Dec 13 2026, a control sequence KaTeX doesn't know in math said at its line (#5907, render.mjs and
//  latex_check's message): 174,403 / 63,754 measured on the shipped build of its merge with master (+130 / +44 over
//  174,273 / 63,710), + 64)
// (176,689 / 64,323: Dec 15 2026, a control sequence KaTeX doesn't know in math said at its line merged with master (after
//  the parser change and notebook HTML's integer attributes above): 176,625 / 64,303 measured on the shipped build, + 64 raw;
//  the gzip fits master's cap)
// (176,734 / 64,395: Dec 15 2026, a control sequence KaTeX doesn't know in math said at its line merged with master after
//  the .bib stop after its last line (#5734): 176,670 / 64,331 measured on the shipped build, + 64)
// (174,943 / 63,977: Dec 13 2026, the TeX Live class names a \documentclass is checked against (#10220): 174,879 /
//  63,913 measured on the shipped build (+542 / +139 over 174,337 / 63,774), + 64)
// (177,193 / 64,605: Dec 16 2026, the TeX Live class names a \documentclass is checked against merged with master after
//  #5907 and #5734: 177,129 / 64,541 measured on the shipped build (master 321d08ee: 176,523 / 64,353), + 64)
// (176,411 / 64,278: Dec 14 2026, reactive notebooks numbered by position (PR #15106: run-verbs.ts reports each code
//  cell's n) in sagebrush-agent-run.js: 176,347 / 64,214 measured by CI on the shipped build of its merge with master
//  81d9657a, 31b35b03 (+175 / +114 over 176,172 / 64,100), + 64)
// (176,574 / 64,429: Dec 16 2026, PR #15106 (reactive notebooks numbered by position) on its merge with master ee55da45,
//  f774eed970: 176,510 / 64,365 measured on the shipped build (bun web/build.ts on a VM; +15 / +106 over master's 176,495 /
//  64,259 above), + 64)
// (177,310 / 64,661: Dec 17 2026, PR #15106 (reactive notebooks numbered by position) merged with master 0aa95005 after
//  #10220 above: 177,246 / 64,597 measured by CI on the shipped build (checks job 154117439703), + 64)
// (177,404 / 64,703: Dec 18 2026, #18185 (the LaTeX editor on the CLI's notebook page: its URLs on that page's own
//  path, web/latex/boot.ts): 177,340 / 64,639 measured by CI on the shipped build (checks job 155015524242), + 64)
// (178,291 / 65,276: Dec 7 2026, how unsupported things fail (William): the source's own marks and gutter for a missing
//  or unsupported package and an undefined control sequence in the page module (diags.ts, the editor), their messages
//  in the tools chunk: 178,227 / 65,212 measured on the shipped build of its merge with master 99e5fdfd (after R0; +4,330 /
//  +1,583 over master's 173,897 / 63,629), + 64)
// (178,717 / 65,433: Dec 14 2026, how unsupported things fail (#5837) on master: 178,653 / 65,369 measured on the shipped
//  build of its merge with master, + 64)
// (178,785 / 65,567: Dec 14 2026, #5837's source-mark code moved from the page module to the tools chunk (#15468): both
//  are in this first use, so it pays the split's own +68 / +134 (178,721 / 65,503 measured, + 64); every .tex open
//  fetches 2,215 / 820 less)
// (180,684 / 65,961: Dec 15 2026, #5837 on master after #9143: 180,620 / 65,897 measured on the shipped build of its
//  merge with master (+4,448 / +1,797 over master's 176,172 / 64,100), + 64)
// (180,994 / 66,069: Dec 15 2026, #5837 on master after #10125 and #10215: 180,930 / 66,005 measured on the shipped
//  build of its merge with master (+4,435 / +1,746 over master's 176,495 / 64,259), + 64)
// (181,582 / 66,329: Dec 17 2026, #5837 merged with master after #10220 and #10779: 181,518 / 66,265 measured on the
//  shipped build (+4,389 / +1,724 over master's 177,129 / 64,541), + 64)
// (181,760 / 66,485: Dec 17 2026, #5837's source-mark styles and drawing moved from the page module to the tools chunk
//  (the +8% line on the LaTeX group): both are in this first use, so it pays the move's own +178 / +156 (page -1,070 /
//  -304, tools +1,248 / +460, measured at the same toolchain): 181,696 / 66,421, + 64)
// (181,877 / 66,520: Dec 18 2026, #5837 merged with master after #15106: CI measured 181,696 / 66,400 at 1e1fef6d
//  (checks job 154816909900), plus #15106's own +117 / +56 in sagebrush-agent-run.js (a file #5837 doesn't touch, so
//  the sums add): 181,813 / 66,456, + 64)
// (181,971 / 66,562: Dec 18 2026, #5837 merged with master after #18185: 181,907 / 66,498 measured by CI on the shipped
//  build at 4ab99d6c (checks job 155517634524), + 64)
// (182,191 / 66,658: Dec 20 2026, #19488 (the document's page, engine/page.mjs in the main LaTeX group; #19960 moves
//  geometry's reader to a lazy chunk): 182,127 / 66,594 measured by CI on the shipped build of its merge with master
//  at 2d14524e, + 64)
// (182,705 / 66,805: Dec 20 2026, #19573 (a package file beside the .tex that stops the preview: said in latex_check, the
//  localpkg warning and its \usepackage line, in the tools chunk) merged with master after #19488: 182,641 / 66,741
//  measured by CI on the shipped build at 9836a7cb (checks job 156371392398), + 64)
// (184,965 / 67,640: Dec 21 2026, #19470 (latex_build's page count: pages.ts's measurePage and pageSlices, and the
//  page's measuring frame, in the tools chunk) merged with master after #19573: 184,901 / 67,576 measured by CI on the
//  shipped build at b509f0b2 (checks job 156870596134), + 64)
// (185,035 / 67,672: Dec 22 2026, #22072's permitted-image placement hook: 184,971 / 67,608 measured by CI on the
//  shipped build at head b25abffd (checks job 157429534797, core 93c07bda3d4c), + 64 each)
// (185,588 / 67,919: Dec 22 2026, #21953 (latex_build's page cuts and title pages) merged with master after #22072:
//  185,524 / 67,855 measured by CI on the shipped build at d09fac22 (checks job 157759930074), + 64 each)
// (185,916 / 68,021: Dec 23 2026, #19379's environment check (#19368) in the expander and the renderer, merged with master at
//  1749b0ef: 185,852 / 67,957 measured on the shipped build, + 64 each)
// (186,064 / 68,063: Dec 23 2026, #22889 (a document's own names, a lazy chunk; its wiring in the first use) merged with
//  master after #19379: 186,000 / 67,999 measured on the shipped build of the merge, + 64 each)
// (186,294 / 68,168: Dec 23 2026, #9161 (safe-markup.ts, shared with the preview's sanitizer: a link's address read as the
//  browser's URL parser reads it, its name kept) merged with master after #22889: 186,230 / 68,104 measured by Node on
//  the shipped build of that merge, + 64 each)
// (186,406 / 68,204: Dec 23 2026, #23013 (two style rules for the marks and columns of a title's authors) merged with
//  master after #9161: 186,342 / 68,140 measured by Node on the shipped build of that merge, + 64 each;
//  Dec 24 2026: 186,429 / 68,181, the preview's last HTML pass lets a sum of lengths through (web/safe-preview.ts))
// (186,608 / 68,273: Dec 24 2026, the style of a row of beamer columns with a width, in the page's: 186,544 / 68,209 measured by
//  Node on the shipped build, + 64 each)
// (186,796 / 68,356: Dec 24 2026, the boxes' two messages in the agent tools' check, merged with master after beamer's
//  columns: 186,732 / 68,292 measured by Node on the shipped build of that merge, + 64 each)
// (186,901 / 68,386: Dec 25 2026, the LaTeX preview's counters: 186,837 / 68,322 measured + 64)
// (187,420 / 68,606: Dec 26 2026, the page kept for use without a network (web/keep-offline.ts), asked for by the page
//  module: 187,356 / 68,542 measured by CI on the shipped build of the merge with master, + 64 each)
// Dec 27 2026, a draft's recovery and an open file's checks in the LaTeX page: 187,441 / 68,532, and #25477's 168 / 62, + 64 each
// Dec 27 2026, the LaTeX page: closing waits for a save under way, and a draft found on opening is kept until its text is
// in the file or a version: 188,349 / 68,887 on the shipped build, + 64 each
// Dec 27 2026, the LaTeX editor in a page of its own beside a chat (#25282): the page module finds its stylesheet and worker
// from its own address, its style on a narrow page, and Run's code can be handed its loader: +167 / +39 and +16 / +6 over
// master 99d26920's 188,357 / 68,890: 188,540 / 68,934 on the shipped build, + 64 each
// Dec 27 2026, Run refuses code whose part of the preview didn't load: 188,561 / 68,964 on the shipped build, + 64 each
// (and both together: 188,744 / 69,011 on the shipped build, + 64 each)
// Dec 27 2026, a .tex of My files that is only listed here is fetched as it's opened (#25088): 188,749 / 69,077 measured by CI on
// the shipped build of the merge with master, + 64 each
// Dec 27 2026 (#26099): the LaTeX editor in a pane says whether its file has all that is typed in it ("Download everything" asks):
// 188,799 / 69,106 on the shipped build of the merge with master, + 64 each
// Dec 27 2026, a paired agent's .tex opens in the LaTeX page: the page module takes the kept drafts, and whether another
// account's page is open, from the frame's host instead of from its own store alone: 188,877 / 69,137 on the shipped build of the merge with master, + 64 each
// Dec 28 2026, a file changed elsewhere to the text shown, or back to what it was, isn't asked about, and nothing is said to be
// saved after a refused write till the file has been read again: 189,235 / 69,252 on the shipped build of the merge with #26055, + 64 each
// Dec 28 2026, the site's first page is the Agents page: the LaTeX page's About leads to the notebook page's own address:
// 189,342 / 69,292 on the shipped build of the merge with master, + 64 each
// Dec 27 2026, the preview's parts not yet seen stand about as high as they will be (#26029): 188,702 / 69,106 on the
// shipped build, + 64 each
// Dec 30 2026, Run says at once that there's no network to start Sage with (#28016): its check and words, in Run's code:
// 189,869 / 69,517 measured by CI on the shipped build of the merge with master, + 64 each
// Dec 30 2026, a slide's title laid out as text, as wide as its slide (#28028), in the page's style: 189,994 / 69,547
// measured on the shipped build of the merge with master, after #28016 and #28022, + 64 each
// Dec 30 2026, Present readies the talk, Sage and what the talk's code imports (#28017), in Run's code: 191,274 / 70,057
// measured on the shipped build of the merge with master, after #28041, + 64 each
// Dec 30 2026, a file renamed or moved while it is typed in keeps what is typed (#28097): 191,539 / 70,154
// measured by CI on the shipped build of the merge with master, + 64 each
// Dec 31 2026, Keep mine keeps the other version as a copy beside the file: 191,883 / 70,286 on the shipped build, + 64 each
// Dec 30 2026, a link in the LaTeX preview goes to its place: what the preview's links ask of the editor, in the editor's module:
// 192,056 / 70,378 on the shipped build of the merge with master, after #28017, + 64 each
// Dec 30 2026, a long document is shown to its end and drawn near the window: how the preview is drawn is a chunk of the page's
// own now, which latex_build doesn't fetch: 189,170 / 69,585 on the shipped build of the merge with master, + 64 each
// Jan 1 2027, the same two with Keep mine's copy beside them, and pictures read again when their folders change: 189,890 / 69,845
// measured by CI on the shipped build of the merge with master, + 64 each
// Jan 2 2027, what is typed is kept in both of the browser's stores: 194,321 / 71,208 on the shipped build of the merge with master, + 64 each
// Jan 2 2027, the two together, the preview as its own chunk and what is typed in both stores: 192,318 / 70,767 on the shipped
// build of the merge with master, + 64 each
const AGG_RAW = 192382, AGG_GZIP = 70831;
// (the reviewed inputs, relative to web/: the entry and what it imports)
// (the review page's run line: a finished run's note in its branch, canon-doc.ts's canonical bytes and blob id, and branch-wake.ts's
//  wake, which needs sha256-hex.ts for the branch store's name)
const INPUTS = ["workspace/run-verbs.ts", "notebook/confine.js", "workspace/paths.ts", "workspace/agent-grant.ts", "workspace/canon-doc.ts", "workspace/branch-wake.ts", "workspace/sha256-hex.ts"];

const web = join(import.meta.dir, "..");
const dist = join(web, "dist"), chunk = join(dist, "sagebrush-agent-run.js");
const fails = [];
if (!existsSync(chunk)) { console.log("test-agent-run-size: FAIL\n  web/dist/sagebrush-agent-run.js is missing: run bun web/build.ts first"); process.exit(1); }
const js = readFileSync(chunk);
const gz = Number(execFileSync("node", ["-e", "process.stdout.write(String(require('zlib').gzipSync(require('fs').readFileSync(process.argv[1]), { level: 9 }).length))", chunk], { encoding: "utf8" }));
console.log(`test-agent-run-size: web/dist/sagebrush-agent-run.js: ${js.length} B raw (cap ${CAP_RAW}, ceiling ${CEILING_RAW}), ${gz} B gzip -9 by Node (cap ${CAP_GZIP}, ceiling ${CEILING_GZIP})`);
if (js.length > CEILING_RAW) fails.push(`${js.length} B raw is over the ceiling ${CEILING_RAW}`);
if (!(gz > 0) || gz > CEILING_GZIP) fails.push(`${gz} B gzipped is over the ceiling ${CEILING_GZIP}`);
if (CAP_RAW && js.length > CAP_RAW) fails.push(`${js.length} B raw is over its cap ${CAP_RAW}`);
if (CAP_GZIP && gz > CAP_GZIP) fails.push(`${gz} B gzipped is over its cap ${CAP_GZIP}`);
if (!CAP_RAW || !CAP_GZIP) fails.push("the caps aren't set: the first reviewed measurement + 64 each");
// (the aggregate, on the SHIPPED LaTeX build: what latex_build's first use costs a visitor. The build says its mode in
//  version.json (latexMode: "shipped", "test" or "off"); a test build carries the LaTeX tests' seams and hosts, so it
//  isn't measured against these caps. Fail closed: a build that should have the editor and doesn't, a missing chunk,
//  or a page that doesn't name the tools chunk is a failure, never a skipped check)
/** The aggregate's verdict for a build: its mode, the row it prints and its failures. `expectLatex`: the run expects
 *  the editor (SAGEBRUSH_LATEX_PREVIEW unset or "1", the build's own default); `gzip` measures one chunk's bytes. */
export function latexAggregate({ version, page, chunks, expectLatex, gzip }) {
  const fails = [], label = "latex_build's first use";
  const mode = version?.latexMode;
  if (!version) return { mode: null, fails: [`${label}: web/dist/version.json is missing or not JSON`] };
  if (!["shipped", "test", "off"].includes(mode)) return { mode: null, fails: [`${label}: version.json's latexMode is ${JSON.stringify(mode)}, not shipped, test or off`] };
  if (version.latex !== (mode !== "off")) fails.push(`${label}: version.json says latex ${JSON.stringify(version.latex)} with latexMode ${mode}`);
  if (mode === "test") return { mode, fails: [...fails, `${label}: this measures the shipped LaTeX build, and this is a test build; rebuild without SAGEBRUSH_LATEX_PREVIEW=test`] };
  if (mode === "off") {
    if (expectLatex) fails.push(`${label}: this build has no LaTeX editor (latexMode off), and this run expects it`);
    return { mode, fails, row: `${label}: not measured, no LaTeX editor in this build` };
  }
  if (!page.includes('"sagebrush-latex-tools.js"')) fails.push(`${label}: the page doesn't name sagebrush-latex-tools.js, in a build with the editor`);
  let raw = 0, gz = 0;
  for (const f of LATEX_FIRST_USE) {
    const b = chunks[f];
    if (!b) { fails.push(`${label} names ${f}, which the build didn't make`); continue; }
    raw += b.length;
    gz += gzip(f);
  }
  const core = typeof version.core === "string" ? version.core.slice(0, 12) : "unknown";
  if (raw > AGG_RAW) fails.push(`${label}: ${raw} B raw is over its cap ${AGG_RAW}`);
  if (gz > AGG_GZIP) fails.push(`${label}: ${gz} B gzipped is over its cap ${AGG_GZIP}`);
  return { mode, fails, raw, gzip: gz, row: `${label} [shipped build, core ${core}] (${LATEX_FIRST_USE.join(" + ")}): ${raw} B raw (cap ${AGG_RAW}), ${gz} B gzip -9 (cap ${AGG_GZIP})` };
}
const gzipFile = (path) => Number(execFileSync("node", ["-e", "process.stdout.write(String(require('zlib').gzipSync(require('fs').readFileSync(process.argv[1]), { level: 9 }).length))", path], { encoding: "utf8" }));
{
  let version = null;
  try { version = JSON.parse(readFileSync(join(dist, "version.json"), "utf8")); } catch {}
  const chunks = Object.fromEntries(LATEX_FIRST_USE.map((f) => [f, existsSync(join(dist, f)) ? readFileSync(join(dist, f)) : null]));
  const expectLatex = expectsLatex(process.env.SAGEBRUSH_LATEX_PREVIEW);
  // (the page as one file: its script, dist/sagebrush-app.js, back inline where the page names it: scripts/notebook-page.mjs)
  const r = latexAggregate({ version, page: readPage(join(dist, "index.html")).toString("utf8"), chunks, expectLatex, gzip: (f) => gzipFile(join(dist, f)) });
  if (r.row) console.log(`test-agent-run-size: ${r.row}`);
  fails.push(...r.fails);
  // (its controls, on fixtures beside the real build: a shipped fixture passes, so the verdict can't just refuse
  //  everything; each fail-closed case fails with its own reason)
  const small = Object.fromEntries(LATEX_FIRST_USE.map((f) => [f, Buffer.from(f)]));
  const fx = (o) => latexAggregate({ version: { core: "0".repeat(40), latex: true, latexMode: "shipped" }, page: 'x("sagebrush-latex-tools.js")', chunks: small, expectLatex: true, gzip: (f) => small[f].length, ...o });
  const controls = [
    ["a shipped fixture passes", fx({}), (v) => v.fails.length === 0 && v.mode === "shipped" && /\[shipped build, core 000000000000\]/.test(v.row)],
    ["a test build is refused, with how to rebuild", fx({ version: { latex: true, latexMode: "test" } }), (v) => v.fails.some((m) => m.includes("rebuild without SAGEBRUSH_LATEX_PREVIEW=test"))],
    ["a page that doesn't name the tools chunk, with latex true, fails", fx({ page: "" }), (v) => v.fails.some((m) => m.includes("doesn't name sagebrush-latex-tools.js"))],
    ["a missing chunk fails", fx({ chunks: { ...small, "sagebrush-latex-run.js": null } }), (v) => v.fails.some((m) => m.includes("sagebrush-latex-run.js, which the build didn't make"))],
    ["no editor when the run expects one fails", fx({ version: { latex: false, latexMode: "off" } }), (v) => v.fails.some((m) => m.includes("this run expects it"))],
    ["no editor in a build without it (SAGEBRUSH_LATEX_PREVIEW=0) passes, unmeasured", fx({ version: { latex: false, latexMode: "off" }, expectLatex: false }), (v) => v.fails.length === 0 && /not measured/.test(v.row)],
    ["a version.json without latexMode fails", fx({ version: { latex: true } }), (v) => v.fails.some((m) => m.includes("latexMode is undefined"))],
    ["no version.json fails", fx({ version: null }), (v) => v.fails.some((m) => m.includes("version.json is missing"))],
    ["latex and latexMode disagreeing fails", fx({ version: { latex: false, latexMode: "shipped" } }), (v) => v.fails.some((m) => m.includes("says latex false with latexMode shipped"))],
    ["over the raw cap fails", fx({ chunks: { ...small, "sagebrush-latex.js": Buffer.alloc(AGG_RAW) } }), (v) => v.fails.some((m) => m.includes("raw is over its cap"))],
    ["over the gzip cap (raw within its own) fails", fx({ gzip: (f) => (f === "sagebrush-latex.js" ? AGG_GZIP : small[f].length) }), (v) => v.fails.some((m) => m.includes("gzipped is over its cap")) && !v.fails.some((m) => m.includes("raw is over"))],
  ];
  for (const [name, v, ok] of controls) if (!ok(v)) fails.push(`control: ${name}: ${JSON.stringify(v)}`);
  // (the build's mode and the run's expectation, as the build and this check compute them: a test build named
  //  shipped, or a run that ignores SAGEBRUSH_LATEX_PREVIEW, would otherwise go unseen, since CI's checks job sees only
  //  the shipped build)
  const modes = [["1", "shipped"], ["test", "test"], ["0", "off"]];
  for (const [m, want] of modes) if (latexModeName(m) !== want) fails.push(`control: SAGEBRUSH_LATEX_PREVIEW=${m} builds latexMode ${JSON.stringify(latexModeName(m))}, not ${want}`);
  let threw = false;
  try { latexModeName("yes"); } catch { threw = true; }
  if (!threw) fails.push("control: an unknown SAGEBRUSH_LATEX_PREVIEW gives a latexMode instead of stopping the build");
  // (and the build uses that name: its import and its version.json line, so writing the mode inline again is seen)
  const buildSrc = readFileSync(join(web, "build.ts"), "utf8");
  if (!/^import \{[^}]*\blatexModeName\b[^}]*\} from "\.\/latex\/build-mode\.mjs";$/m.test(buildSrc)) fails.push("control: web/build.ts doesn't import latexModeName from ./latex/build-mode.mjs");
  if (!/^\s*latexMode: latexModeName\(LATEX_MODE\),$/m.test(buildSrc) || (buildSrc.match(/^\s*latexMode:/gm) ?? []).length !== 1) fails.push("control: web/build.ts's version.json doesn't write latexMode as latexModeName(LATEX_MODE), once");
  const expects = [[undefined, true], ["", true], ["1", true], ["0", false], ["test", false]];
  for (const [env, want] of expects) if (expectsLatex(env) !== want) fails.push(`control: SAGEBRUSH_LATEX_PREVIEW=${JSON.stringify(env)} ${want ? "should" : "shouldn't"} expect the editor`);
  console.log(`test-agent-run-size: the aggregate's ${controls.length} controls checked, and the build mode's ${modes.length + 1 + expects.length + 2}`);
}

// (built again, with web/build.ts's options: the same bytes, from exactly the reviewed inputs)
const out = mkdtempSync(join(tmpdir(), "sb-agent-run-size-"));
try {
  const r = await Bun.build({ metafile: true, entrypoints: [join(web, "workspace", "run-verbs.ts")], outdir: out, naming: "sagebrush-agent-run.js", target: "browser", format: "esm", minify: true });
  if (!r.success) fails.push("the entry doesn't build: " + r.logs.join("; "));
  else {
    if (!readFileSync(join(out, "sagebrush-agent-run.js")).equals(js)) fails.push("web/dist/sagebrush-agent-run.js isn't what its entry builds to now");
    const inputs = Object.keys(r.metafile?.inputs ?? {}).map((p) => relative(web, join(process.cwd(), p)).replace(/\\/g, "/")).sort();
    const want = [...INPUTS].sort();
    if (JSON.stringify(inputs) !== JSON.stringify(want)) fails.push(`its inputs aren't the reviewed census: ${JSON.stringify(inputs)} (want ${JSON.stringify(want)})`);
  }
} finally { rmSync(out, { recursive: true, force: true }); }

// (lazy, and not in the pairing chunk)
const page = readPage(join(dist, "index.html")).toString("utf8");
if (!page.includes('"sagebrush-agent-run.js"')) fails.push("index.html no longer names sagebrush-agent-run.js for its dynamic import");
if (/<script[^>]*sagebrush-agent-run\.js|import\s[^;(]*from\s*["'][^"']*sagebrush-agent-run\.js|<link[^>]*sagebrush-agent-run\.js/.test(page)) fails.push("index.html loads sagebrush-agent-run.js at first paint");
const pairing = readFileSync(join(dist, "sagebrush-agent.js"), "utf8");
for (const mark of ["sandbox didn't start", "the files you can read are over"]) if (pairing.includes(mark)) fails.push(`the pairing chunk carries the runs' code (${JSON.stringify(mark)})`);
// (site-only: the site serves the same bytes; the app none)
if (existsSync(join(web, "site", "public", "index.html"))) {
  const site = join(web, "site", "public", "sagebrush-agent-run.js");
  if (!existsSync(site) || !readFileSync(site).equals(js)) fails.push("web/site/public/sagebrush-agent-run.js isn't the built chunk");
}
// (pinned in the app's build, statically: its site-only list names the chunk, so the app never ships it (the hardening review's
//  SIZE-APP-4); and, where the app is built, its output has none)
const appBuild = readFileSync(join(web, "..", "app", "build-frontend.mjs"), "utf8");
const siteOnly = /const SITE_ONLY = new Set\(\[([^\]]*)\]\)/.exec(appBuild)?.[1] ?? "";
if (!/"sagebrush-agent-run\.js"/.test(siteOnly)) fails.push("app/build-frontend.mjs's SITE_ONLY doesn't name sagebrush-agent-run.js");
const app = join(web, "..", "app", "dist");
if (existsSync(app) && existsSync(join(app, "sagebrush-agent-run.js"))) fails.push("the app carries sagebrush-agent-run.js, which it never runs");

if (fails.length) { console.log("test-agent-run-size: FAIL\n  " + fails.join("\n  ")); process.exit(1); }
console.log("test-agent-run-size: ok");
