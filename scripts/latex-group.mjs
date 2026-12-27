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
  TABLES: "dist/sagebrush-latex-tables.js",
  LENGTHS: "dist/sagebrush-latex-lengths.js",
  REDRAW: "dist/sagebrush-latex-redraw.js",
  TOOLS: "dist/sagebrush-latex-tools.js",
  PRESENT: "dist/sagebrush-latex-present.js",
  DOC: "dist/sagebrush-latex-doc.js",
  BEAMER: "dist/sagebrush-latex-beamer.js",
  ALGORITHMS: "dist/sagebrush-latex-algorithms.js",
  EXAM: "dist/sagebrush-latex-exam.js",
  FIGURES: "dist/sagebrush-latex-figures.js",
  FRAME: "dist/sagebrush-latex-frame.js",
  SANDBOX: "dist/sagebrush-latex-sandbox.js",
  BOXES: "dist/sagebrush-latex-boxes.js",
  MATH: "dist/sagebrush-latex-math.js",
  FRONTMATTER: "dist/sagebrush-latex-frontmatter.js",
  GEOMETRY: "dist/sagebrush-latex-geometry.js",
  JOURNALS: "dist/sagebrush-latex-journals.js",
  LISTS: "dist/sagebrush-latex-lists.js",
  INTERNALS: "dist/sagebrush-latex-internals.js",
  DOCNAMES: "dist/sagebrush-latex-docnames.js",
  NATBIB: "dist/sagebrush-latex-natbib.js",
  PROGRAMMING: "dist/sagebrush-latex-programming.js",
  REFNAMES: "dist/sagebrush-latex-refnames.js",
  SAGESHOW: "dist/sagebrush-latex-sageshow.js",
  PYTHONTEX: "dist/sagebrush-latex-pythontex.js",
  BIB: "dist/sagebrush-latex-bib.js",
  NAMES: "dist/sagebrush-latex-names.js",
  RUN: "dist/sagebrush-latex-run.js",
  INTERACT: "dist/sagebrush-latex-interact.js",
  VIEW: "dist/sagebrush-latex-view.js",
  KEPT: "dist/sagebrush-latex-kept.js",
  READER: "dist/sagebrush-latex-reader.js",
  DRAWN: "dist/sagebrush-latex-drawn.js",
  SHARE: "dist/sagebrush-latex-share.js",
  HL: "dist/sagebrush-latex-hl.js",
  TIMETRAVEL: "dist/sagebrush-latex-timetravel.js",
};
// The group's ceiling, a long-term limit with headroom, raised rarely and by a ruling (#14607). Each change's growth is
// checked in the size gate instead (scripts/size-measure.mjs: the rows latex/group and latex/group.gzip, measured on
// the base and the merge by the same job, limit 1% of the base with no floor), so ordinary LaTeX changes no longer
// edit this line and two LaTeX branches no longer conflict on it. The per-change history of the old cap (2026-10-29 to
// 2026-12-14, last 348,416 / 119,633: measured + 64 on each landing) lives in those changes' SIZE reviews.
export const LATEX_CAPS = { raw: 400000, gzip: 140000 };
export const gz = (b) => gzipSync(b, { level: 9 }).length;

// Each lazy chunk's ceiling, raw and gzip in KiB. A chunk is fetched only on its own use, so it is outside the group.
// The ceilings are long-term limits with headroom, as the group's: what CI measured on master cbac36d5 (Dec 26 2026) plus
// 10%, rounded up to a KiB; the size review may raise one (design/size-gate.md). No exact size is kept here: each change's growth is checked by the
// size gate (scripts/size-measure.mjs: the rows latex/sagebrush-latex-<name> and ….gzip, base against merge; its limit is
// in design/size-gate.md), so ordinary LaTeX changes don't edit these lines. The history of the exact caps before is in
// git and in those changes' SIZE reviews.
// One line a chunk, sorted by name, with what the chunk is and what must stay out of it. A chunk of LATEX_LAZY without a
// line here fails.
const kib = (label, raw, gzip) => ({ label, raw: raw * 1024, gzip: gzip * 1024 });
export const LATEX_LAZY_CAPS = {
  // (the agent pairing, web/latex/agent.ts, fetched only to connect an agent. No run's execution, result, snapshot or
  //  output code may enter it: those are run-holder.ts's and the Run chunk's; nor the handover of a bare link
  //  (pair-handoff.ts) or the branch history's checks and runs (git-verbs.ts), their own pages' only)
  AGENT: kib("the LaTeX agent pairing's chunk", 79, 27),
  // (algorithms' and pseudocode's code, the worker's, fetched when a document uses it)
  ALGORITHMS: kib("the LaTeX algorithms chunk", 10, 4),
  // (beamer's frames, blocks and overlays, engine/beamer.mjs: a document without slides never pays for it)
  BEAMER: kib("the LaTeX beamer chunk", 22, 10),
  // (a .bib's reading, bib.ts: fetched when a document has a .bib read and no .bbl)
  BIB: kib("the LaTeX .bib chunk", 25, 10),
  // (framed's and tcolorbox's boxes, engine/boxes.mjs: fetched when a document has one. Only this chunk bundles it)
  BOXES: kib("the LaTeX boxes chunk", 6, 3),
  // (source comments: a document without comments never pays for them)
  COMMENTS: kib("the LaTeX comments' chunk", 13, 5),
  // (a document's live comments, comments-doc.ts and comments-core.mjs: fetched only when a .tex has a comments file or
  //  someone comments in it)
  COMMENTS_DOC: kib("the LaTeX document comments' chunk", 44, 18),
  // (a published document opened read only, doc.ts: fetched only for a /?tex-doc= link)
  DOC: kib("the LaTeX read-only document's chunk", 4, 2),
  // (the names a document prints, redefined or in babel's languages, engine/docnames.mjs: fetched when one is used)
  DOCNAMES: kib("the LaTeX document names chunk", 19, 8),
  // (the preview's chunks in the page, which of a long document's are drawn, drawn.ts, and its printing, print.ts: fetched
  //  with the engine as a file opens, never by latex_build)
  DRAWN: kib("the LaTeX preview's drawing chunk", 16, 7),
  // (the exam class's questions, points and answer space: fetched when a document is of that class)
  EXAM: kib("the LaTeX exam chunk", 7, 3),
  // (TikZ's drawing, engine/figures.mjs with tikz.mjs and tikz-plot.mjs: a document without pictures never pays for it)
  FIGURES: kib("the LaTeX figures chunk", 99, 39),
  // (the editor's own page, /tex-frame/, frame.ts with boot-place.ts: loaded only by the Agents page, for a .tex of a
  //  host or of My files)
  FRAME: kib("the LaTeX editor's own page's chunk", 119, 50),
  // (journal classes' front matter, engine/frontmatter.mjs: revtex, aastex and elsarticle; an article never pays for it)
  FRONTMATTER: kib("the LaTeX front matter chunk", 17, 7),
  // (geometry's options read into the page, engine/geometry.mjs: fetched when a document loads geometry)
  GEOMETRY: kib("the LaTeX geometry chunk", 8, 4),
  // (the preview's code blocks coloured, hl.ts with the notebook's highlight.js: fetched once a preview has one)
  HL: kib("the LaTeX highlighting chunk", 5, 3),
  // (a Run's @interact widgets, interact.ts: fetched only once a Run or a preview has one)
  INTERACT: kib("the LaTeX interact chunk", 11, 5),
  // (LaTeX's own programming commands, engine/internals.mjs: \@startsection, \@for, a package's options, short verbatim
  //  characters; the main group has their names only)
  INTERNALS: kib("the LaTeX programming commands chunk", 10, 4),
  // (the astronomy journal abbreviations' text, engine/journals.mjs: fetched when a document uses one)
  JOURNALS: kib("the LaTeX journal abbreviations chunk", 3, 1),
  // (what is typed and isn't in its file yet, kept.ts with the Agents page's keeper of such text: fetched beside the editor)
  KEPT: kib("the LaTeX typed text chunk", 48, 20),
  // (lengths of the document's own, expressions and \kern's, engine/lengths.mjs: fetched when a document has one)
  LENGTHS: kib("the LaTeX lengths chunk", 14, 7),
  // (the lists' options, engine/lists.mjs: enumitem's and enumerate's labels, resume and series, calc's expressions:
  //  fetched when a document loads one of them)
  LISTS: kib("the LaTeX lists chunk", 32, 13),
  // (macros and column specifications for what KaTeX lacks, engine/mathfix.mjs: a document whose formulas KaTeX draws as
  //  written never pays for it)
  MATH: kib("the LaTeX math fix-ups' chunk", 15, 6),
  // (TeX Live's package, class and command names, tex-names.ts, with engine/classify.mjs: names only)
  NAMES: kib("the LaTeX names chunk", 104, 39),
  // (natbib's citations, engine/natbib.mjs: fetched when a document loads natbib)
  NATBIB: kib("the LaTeX natbib chunk", 16, 7),
  // (the presenter, present.ts with overlay.ts: fetched only when Present is pressed)
  PRESENT: kib("the LaTeX presenter's chunk", 7, 3),
  // (TeX programming, engine/programming.mjs: fetched when a document has \newcount, \loop, \ifmmode or \MakeUppercase,
  //  or loads ifthen or etoolbox)
  PROGRAMMING: kib("the LaTeX programming chunk", 37, 15),
  // (PythonTeX's results pass, engine/pythontex.mjs: fetched only when a document has a result to read back, never for
  //  one that only has PythonTeX items)
  PYTHONTEX: kib("the LaTeX PythonTeX results chunk", 6, 3),
  // (the preview's links, reader.ts: fetched as a file opens, never by latex_build)
  READER: kib("the LaTeX reader chunk", 6, 3),
  // (a long document drawn in steps and its edits in part, engine/redraw.mjs: fetched when a text has 100,000 characters)
  REDRAW: kib("the LaTeX partial drawing chunk", 13, 6),
  // (cleveref's and \nameref's texts, engine/refnames.mjs)
  REFNAMES: kib("the LaTeX reference names chunk", 6, 3),
  // (Run's code, run-core.mjs: fetched on the first Run. The page imports it only lazily, never eagerly)
  RUN: kib("the LaTeX Run chunk", 22, 9),
  // (how code items' results are shown, engine/sageshow.mjs)
  SAGESHOW: kib("the LaTeX code results chunk", 12, 5),
  // (the classes that page's Run starts Sage with, sandbox.ts: fetched at the first Run there)
  SANDBOX: kib("the LaTeX editor's own page's Run classes", 45, 17),
  // (a shared talk's view: loaded by the share page, for a .tex only)
  SHARE: kib("the LaTeX shared talk's chunk", 5, 3),
  // (tabular, tabular*, tabularx and longtable, engine/tables.mjs: fetched when a document has a table)
  TABLES: kib("the LaTeX tables chunk", 14, 6),
  // (TimeTravel, web/timetravel/ with the history's store: fetched at a document's first change, or as it's first shown)
  TIMETRAVEL: kib("the LaTeX TimeTravel chunk", 48, 18),
  // (the agent tools' work, tools.ts: latex_build, latex_check's report and latex_render's pictures, on an agent's first
  //  call, and the source's marks (diags.ts), fetched when a check has one. Its shared rules are handed in by the page
  //  module, not bundled again)
  TOOLS: kib("the LaTeX agent tools' chunk", 29, 12),
  // (where you were in a .tex, view.ts with view-state.ts: fetched as a file opens)
  VIEW: kib("the LaTeX view chunk", 4, 2),
};

/**
 * Each lazy chunk of `files`, measured against its own ceiling. Not ok: over it, not in this tree (present false), or
 * without a ceiling (cap null: a new chunk needs its line in LATEX_LAZY_CAPS). A ceiling whose chunk is gone is a row
 * too (name undefined), so a stale line doesn't stay.
 */
export function latexLazy(files, lazy = LATEX_LAZY, caps = LATEX_LAZY_CAPS) {
  return [...new Set([...Object.keys(lazy), ...Object.keys(caps)])].map((key) => {
    const name = lazy[key], cap = Object.hasOwn(caps, key) ? caps[key] : null, p = files.get(name);
    const row = { key, name, label: cap?.label ?? "the LaTeX chunk " + key + " (no ceiling in LATEX_LAZY_CAPS)", cap };
    if (!p) return { ...row, present: false, ok: false };
    const b = readFileSync(p), raw = b.length, gzip = gz(b);
    return { ...row, present: true, raw, gzip, ok: !!cap && raw <= cap.raw && gzip <= cap.gzip };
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
