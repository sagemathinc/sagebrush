<!-- description: Exactly what to expect from Sagebrush's LaTeX editor: a web page as you type, not a PDF; which commands, environments and packages it shows, what it shows instead for the rest, and how its output differs from pdflatex's. For people and for agents. -->
<!-- disclosure: Written by Claude Opus 5.5, an AI model made by Anthropic, from the code and tests of the Sagebrush project, led by William Stein (SageMath, Inc.). Every row was checked with `sagebrush latex check` and `render` on November 10, 2026. -->
# How Sagebrush's LaTeX differs from LaTeX

Sagebrush's LaTeX editor shows your `.tex` as a **web page that updates
as you type**. It isn't TeX and it doesn't make a PDF. Part of LaTeX
is supported. This page lists what is, what isn't and what you see
instead, and where the output differs from `pdflatex`'s.

How it works inside, and how it is tested against TeX Live:
[How the LaTeX preview works](01-how-it-works.md).

## What you get

- A preview beside the source, updated as you type, in the browser. No
  TeX installation and no server.
- Beamer documents as slides, and **Present** to show them full screen,
  step by step.
- **File ▸ Print or save as PDF…** from the preview: the browser's
  print dialog prints the rendered page. There is no TeX-to-PDF compiler.
- SageTeX and PythonTeX code run when you press **Run**: Sage code by
  Sagebrush's own Sage, Python code by its Python.
- The same preview on the command line, for agents:
  `sagebrush latex check`, `render` and `run` (see [For agents](#for-agents)).
- **Comments** on the source, kept beside it in `FILE.tex.comments.json`;
  **Agent** connects an agent on this computer (Claude Code, Codex, …) to
  read and answer them and edit the `.tex`.

## Supported

Supported means the preview shows it, not that it looks exactly as in
the PDF (see [Differences from pdflatex's output](#differences-from-pdflatexs-output)).

| area | what is shown | notes |
|---|---|---|
| Document classes | `article`, `report`, `book`, `amsart`, `memoir`, `beamer` and others | the class sets numbering depth; its page layout isn't used |
| Your own macros | `\newcommand`, `\renewcommand`, `\def`, `\newenvironment`, counters, conditionals | expanded as TeX does, with bounds on work, so a runaway macro stops |
| Several files | `\input`, `\include`, a `.sty` file beside the `.tex` | found from the document's folder as TeX finds them, `../` included, never above the workspace's top folder |
| Structure | `\part` to `\subparagraph`, `\maketitle`, `\tableofcontents`, `abstract`, `\appendix` | |
| Text | `\textbf`, `\textit`, `\emph`, `\texttt`, `\textsc`, `\underline`, sizes, `\footnote` (also `[n]`), `\footnotemark`, `\footnotetext`, `\marginpar`, `\verb`, `verbatim` | |
| Lists | `itemize`, `enumerate`, `description` | enumitem's label=, ref=, start=, resume and series= options are followed (with \arabic\*, \alph\*, \roman\* and their capitals), its short labels, \setlist and \newlist too, and the enumerate package's labels; spacing options are read and not drawn |
| Mathematics | `$…$`, `\[…\]`, `equation`, `align`, `gather`, `multline`, `split`, `aligned`, `cases`, matrices, `alignat`, `flalign`, `subequations`; in math `\tag`, `\intertext`, `\text`, `\boxed`, `\cancel`; `\DeclareMathOperator` | typeset by KaTeX |
| Theorems | `\newtheorem`, `\theoremstyle`, `proof` | |
| References | `\label`, `\ref`, `\eqref`, `\pageref`, `\nameref`, `\autoref`, `\cref`, `\Cref` | resolved at once, no second run |
| Floats | `figure`, `table`, `\caption`, `\includegraphics` | shown where they are written |
| Tables | `tabular`, `tabularx`, `longtable`, `array`, `\multicolumn`, `\hline`, `\cline`, `\toprule`, `\midrule`, `\bottomrule`, `\cmidrule` | |
| Links and color | `\url`, `\href`, `\hyperref`, `\textcolor`, `\color`, `\colorbox`, `\definecolor` | |
| Boxes | `framed`, `shaded`, `snugshade`, `leftbar`, `tcolorbox`, `\tcbox`, `\newtcolorbox` | Basic colors, titles, dimensions, corners and alignment. The preview reports unsupported options and libraries. |
| Code | `lstlisting`, `minted`, `Verbatim`, `\lstinline` | shown as written, not highlighted |
| Citations | `\cite`, `\citet`, `\citep`, `thebibliography` with `\bibitem`, natbib's numbers and sort&compress options | \bibliography reads the .bbl BibTeX made beside the .tex, or with none, the .bib files it names, in BibTeX's plain style; see BibTeX below |
| Beamer | frames, `block`, `columns`, overlays (`\pause`, `<2->`, `\only`, `\uncover`, `\alt`), each theme's headers and footers | the preview shows every overlay step at once; Present steps through them |
| SageTeX | `\sage`, `\sageplot`, `sageblock`, `sagesilent`, and `@interact` widgets | see [SageTeX](#sagetex-and-interact) |
| PythonTeX | `\py`, `pycode`, `pyblock`, `\printpythontex` | see [PythonTeX](#pythontex) |

## Not supported, and what you see instead

Apart from the two silent differences below, nothing is dropped without a mark. A command the preview doesn't know is
shown as a **grey chip** with its name, for example `\multirow`, and its
argument is shown as text after it. An environment it doesn't know is
shown as a **plain box** with its content. `sagebrush latex check` lists
each one with its line.

| what | what you see instead |
|---|---|
| `\multirow`, `\addlinespace`, `\rotatebox`, `\resizebox`, `\scalebox`, `\reflectbox`, `\mintinline` | a grey chip, then the argument as text |
| siunitx: `\SI`, `\si`, `\num`, `\qty`, `\unit`, `\ang` | a grey chip, then the number or unit as written |
| biblatex: `\autocite`, `\textcite`, `\parencite`, `\footcite`; natbib: `\citeauthor`, `\citeyear` | a grey chip, then the key as text |
| babel and csquotes: `\selectlanguage`, `\foreignlanguage`, `otherlanguage`, `\enquote` | a grey chip or a plain box; the text itself is shown |
| `subfigure`, `algorithm`, `algorithmic`, `mdframed`, `landscape` | a plain box with the content |
| TikZ pictures that use matrices, pics, edges, plots, decorations or a pgfplots axis: `tikzpicture` | a placeholder naming what isn't drawn yet. TikZ's paths (lines, curves, circles and arcs, grids, arrows), clips, styles, transforms, `\foreach`, `\definecolor` and nodes (the text in a picture, its anchors and placement) are drawn |
| BibTeX and biber: `\bibliography` with a `.bib` file and no .bbl beside the .tex | the .bib is read and its cited entries listed in BibTeX's plain style (sorted by author, numbered), whatever `\bibliographystyle` says; a `\cite` of a key the .bib doesn't have shows [?]. If the .bib isn't found either: the line "[bibliography from refs.bib: BibTeX is not run]", and `\cite` shows the key in brackets, [knuth84]. For your own style, run BibTeX once and keep its .bbl beside the .tex: the preview reads it |
| PythonTeX's other commands and environments (pyc, pys, pyb, pyconsole, pysub, pyverbatim, and the families other than py) | the code as written, or a "not run" mark where its results would go |

A package named in `\usepackage` isn't loaded: its commands work only if
they are in the Supported table. A `.sty` file beside your `.tex` is the
exception: it is loaded and run as TeX.

Two silent differences are known: a `@{…}` column separator in a table
is dropped, and biblatex's `\printbibliography` shows nothing.

## What the source marks

The source says what a real LaTeX run would stop on, and what the preview
doesn't draw, at the line: the name is coloured, and a marker in the gutter
beside it gives the message when you hover it. The preview itself stays
clean.

| in the source | marked as |
|---|---|
| `\usepackage{fubar}`, a package TeX Live doesn't have | an error: ``LaTeX Error: File `fubar.sty' not found.`` |
| a misspelt command, one letter from one of LaTeX's: `\uspackage`, `\textbg` | an error: `Undefined control sequence \uspackage` |
| a real package the preview doesn't support: `pst-node`, `tikz-cd`, `multirow` | a warning: `package pst-node is not supported in the preview yet`, once |

Packages whose effect the preview doesn't need to show (input and font
encodings, fonts, page layout and spacing, headers and footers, such as
`inputenc`, `geometry`, `microtype`, `fancyhdr`) are not marked. An
environment from a package the preview doesn't draw, such as `psmatrix`
(pst-node) or `tikzcd` (tikz-cd), is a placeholder in the preview naming
both, in a display `\[...\]` too.

## Differences from pdflatex's output

| | the PDF | Sagebrush's preview |
|---|---|---|
| Pages | fixed pages, page breaks, headers and footers | one continuous web page; Beamer frames are slides |
| Fonts | Computer Modern, or the fonts the document loads | the browser's fonts for text; KaTeX's fonts for mathematics |
| Line breaks and spacing | TeX's paragraph breaking | the browser's |
| Floats | placed by TeX (`[t]`, `[h]`, ...) | where they are written |
| References | after a second run | at once |
| Bibliography | from BibTeX or biber | `thebibliography` written in the document, the .bbl BibTeX made beside the .tex, or the .bib in plain's style |
| Pictures | TikZ and pgfplots drawn | TikZ's paths and nodes drawn, a node's text in KaTeX's Computer Modern-based fonts, sized from KaTeX's layout metrics; pgfplots as a placeholder |
| Speed | about 0.5 to 20 s to remake the PDF after an edit | about 25 to 260 ms from a keystroke to the preview ([benchmark](01-how-it-works.md)) |

## SageTeX and @interact

- `\sage{…}`, `\sageplot{…}`, `sageblock` and `sagesilent` run when you
  press **Run** (or Shift+Enter, also while presenting): in document
  order, in one Sage session in the browser. Nothing runs without that.
- If an item fails, the items after it don't run, and each says so.
  Here that includes the PythonTeX code after it, since both run in one
  document order. Real SageTeX and PythonTeX run separately, so a
  failure in one doesn't stop the other.
- A `\sage{…}` or `\sageplot{…}` that the preview doesn't show, such as
  one inside `\index{…}`, or in a `\title` with no `\maketitle`, isn't
  run, and the items after it are. If LaTeX would print it, the top of the
  preview says that it isn't shown. A `sagesilent` or `sageblock` that the
  preview doesn't show, such as one in the preamble, still stops the items
  after it, which may need what it defines.
- Results are kept beside the document, in `FILE.tex.results.json`. A
  result stays valid while its item and every item before it are
  unchanged. A changed item keeps its last value, shown faded, until
  you run again.
- Sage's `@interact` inside `sagesilent` or `sageblock` draws its
  controls. After a Run they are live, in the preview and in Present:
  change one and the function runs again. This is a Sagebrush extension:
  real LaTeX with SageTeX stops at it (`NameError: name 'interact' is
  not defined`).
- A plot wider than the slide's text stops at the text's edge here; in
  the PDF it runs past the margin.
- A `sageblock` whose last line is a plot shows that plot under its code
  here, as a notebook cell does. Real SageTeX shows only the code; put
  the plot in the document with `\sageplot{…}`.
- The code can read, but not change, the `.tex` itself and the files in
  the document's folder that the code names: the modules it imports
  (`from helper import f` gives it `helper.py`), the files whose paths it
  writes in quotes (`'data.csv'`), and the files those name in turn, up to
  500 files and 64 MB in all. Other files in the folder aren't given and
  don't count. A file reached only by a path built while the code runs,
  such as `open('data' + str(i) + '.csv')`, isn't given: Python reports it
  as not found.

## PythonTeX

- `\py{…}`, `pycode` and `pyblock` run when you press **Run**, with the
  SageTeX code, in document order. They run as plain Python, in a
  session of their own: Sage's names aren't in it.
- As in PythonTeX, their results are LaTeX. `\py`'s value and what
  `pycode` prints appear where the code stands; what a `pyblock` prints
  appears at the next `\printpythontex`. A `pyblock` also shows its code.
- Results are kept in the same results file, and stay valid and go stale
  as SageTeX's do. A stale result is shown faded; what it defines still
  holds, as in TeX.
- A result can't add code: code that comes only from a result (a `\py`
  or `pycode` it writes, a macro it defines, an `\input` it generates)
  isn't run, and says so. If a result changes which code runs at some
  place, the items there say so; press **Run** again to update.
- Inside `\py{…}` the preview supports plain Python expressions, without
  TeX commands.
- Code in `pycode` or `pyblock` that is indented as a whole (every line by
  the same amount) is dedented first and runs; real PythonTeX stops there
  with an IndentationError.

## Sagebrush only

These are Sagebrush's own, in no LaTeX package, so real LaTeX stops at
each of them. They're named in SageTeX's style.

- `\magma{…}` runs a Magma expression and shows what Magma prints, on
  one line, in the text's monospace (a value that prints on several
  lines is an error that says to use `magmablock`). Real LaTeX:
  "Undefined control sequence".
- `magmablock` shows its code, then everything Magma printed. Real
  LaTeX: "Environment magmablock undefined".
- `magmasilent` runs its code and shows nothing. Real LaTeX:
  "Environment magmasilent undefined".
- Magma's variables carry from item to item, in a session of their own,
  apart from Sage's and Python's. They run with Run, in document order,
  and a Magma error stops the items after it, as any item's does.
- `quit;` and `exit;` end only that item: the items after it still run,
  with its values kept (a document has nothing to quit to).
- A document that defines `\magma`, `magmablock` or `magmasilent` itself
  uses its own, and Sagebrush's is off for that name; `sagebrush latex
  check` says so.

## For agents

- `npx sagebrush latex check FILE.tex` (`--json` for JSON) lists what the
  preview can't show or found wrong, each with its line: unsupported
  commands and environments, mathematics KaTeX can't typeset, missing
  images and files, code not run, expansion stopped. It exits 1 on an
  error.
- `npx sagebrush latex render FILE.tex --png DIR` writes one PNG per
  frame (per page for other documents); `--pdf OUT.pdf` prints the
  preview to a PDF.
- `npx sagebrush latex run FILE.tex` runs the SageTeX code and keeps the
  results.
- In the editor, the WebMCP tools `latex_check` and `latex_render` do
  the same.
- Write for what is supported above. Check after every change, and look
  at the PNGs.
