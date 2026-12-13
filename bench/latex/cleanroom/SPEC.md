# Clean-room spec: TikZ smooth plots, `\foreach` ranges, BibTeX's plain style

Every statement here comes from a public manual, cited by section, or defers to the corpus (`expected/`, TeX Live's
own output, made by `generate.mjs`). None comes from TeX Live's source files (`.code.tex`, `.sty`, `.bst`): the
person who wrote this spec had read some of them earlier, so the spec says only what the manuals say. Where a
manual is silent, the corpus decides: match TeX Live's output, and don't guess a rule from anywhere else.

Manuals:
- [PGF] *The TikZ and PGF Packages*, manual for version 3.1.11a (`pgfmanual-3.1.11a.pdf`, the pgf-tikz/pgf release
  asset), the version in the TeX Live that made the corpus.
- [BTX] Oren Patashnik, *BibTeXing* (`btxdoc.pdf`, CTAN biblio/bibtex/base), February 8, 1988.

## 1. Plots (`plot`)

1.1 Points given inline: `plot coordinates {(x1,y1) (x2,y2) ...}` [PGF §22.3]. `plot` continues the current
path: `(0,0) -- (1,1) plot coordinates {...}` moves to the plot's first point, while `-- plot coordinates {...}`
draws a line to it [PGF §22.3, the example "the difference between plot and --plot"].

1.2 A function: `plot (expr-x, expr-y)`, evaluated for values of a variable, `\x` by default [PGF §22.5].
- `variable=<macro>`: the variable, initially `\x`.
- `samples=<number>`: the number of samples, initially 25.
- `domain=<start>:<end>`: where the samples are taken, initially `-5:5`.
- `samples at=<list>`: the exact positions, in `\foreach` syntax (so `...` works). It overrules `samples` and
  `domain`, and setting either of those overrules it [PGF §22.5].
How the samples are spread over the domain, and the order when start > end, is not stated: the corpus decides
(cases `fn-*`). Plot options are local to the plot [PGF §22.5, the paragraph on local options].

1.3 `sharp plot` (the default) joins the points with straight lines; `smooth` joins them with a smooth curve;
`smooth cycle` with a closed smooth curve [PGF §22.8].

1.4 `tension=<value>`: how tight the smoothing is, lower values giving sharper corners. "A value of 1 results in a
circle if four points at quarter-positions on a circle are given. The default is 0.55." [PGF §22.8]

1.5 The curve [PGF §65.1, `\pgfplothandlercurveto`]: a curve-to segment for each point after the first. For three
consecutive points x, y, z with y between them, the control points around y are y + s and y − s, where s is the
vector z − x scaled by the tension factor. "The first control point at the beginning of the curve will be the
beginning itself, once more; likewise the last control point is the end itself." How the TikZ `tension` value
relates to that scaling factor is not stated; the corpus decides (cases `coords-*`, each tension in
{default, 0, 0.25, 0.55, 1, 1.5}). `\pgfplothandlerclosedcurve` (`smooth cycle`) adds a closed curve through the
points [PGF §65.1]; its control points at the joins are not stated: the corpus decides (cases `*-cycle*`).

1.6 Degenerate inputs (one point, two points, a repeated point, vertical runs) are not described: the corpus
decides (cases `coords-one-*`, `coords-two-*`, `coords-repeat-*`, `coords-vertical-*`).

## 2. `\foreach` lists [PGF §88]

2.1 `\foreach <variables> in <list> <commands>`: the commands run once for each list item, the variable set to
it; a list is comma-separated in braces, or a macro holding one.

2.2 The dots. When an item is `...` after two numbers x and y, with a number z after it, "x,y,...,z" is replaced
by x, x+d, x+2d, ..., x+md with d = y − x and m the largest number such that x+md ≤ z (d > 0) or x+md ≥ z
(d < 0) [PGF §88, "The dots notation"]. Fractional steps that aren't multiples of 2^−n give rounding errors: the
manual's own example is `0,0.1,...,0.5` giving 0, 0.1, 0.20001, 0.30002, 0.40002 [PGF §88]. Match those values
exactly as the corpus has them (case `dec-step` and others): they are TeX Live's arithmetic, not decimal.

2.3 With only x before the dots, d is 1 if z > x, else −1: `9,...,3.5` gives 9, 8, 7, 6, 5, 4 [PGF §88].

2.4 Letters: `a,...,m` gives a to m; `Z,X,...,M` gives Z, X, V, T, R, P, N [PGF §88].

2.5 Context: items with the same pattern around a number or letter, e.g. `2^1,2^...,2^7` or `A_1,..._1,H_1`
[PGF §88, "contextual replacement"].

2.6 Items before and after a range stay as they are: `a,b,9,8,...,1,2,2.125,...,2.5` [PGF §88].

2.7 Pairs: an item starting with ( runs to the next ) [PGF §88, "Special handling of pairs"].

2.8 Not described, the corpus decides: an empty list, spaces around items, units (`0cm,1cm,...,3cm`), a step
pointing away from z (`1,2,...,1`).

2.9 A step of zero (`1,1,...,5`): TeX Live's `\foreach` never ends on it (generate.mjs had to leave it out), so there
is no output to match. The preview refuses it: `expandForeach` calls `h.fail` with a plain message, before making any
item (tested in web/latex/test-latex-cleanroom.mjs). So does any range that would make more than `h.limit` items.

## 4. A dimension's printed value (`\the`)

4.1 `dimenText(sp)`: exactly what TeX Live's `\the` writes for a dimension of `sp` scaled points, without "pt"
(expected/the-dimen.json, "sp": rounding edges, negatives, tiny values, the largest). Nothing else specifies it.

4.2 `dimenSp(text)`: a decimal in pt as TeX reads it, so that `dimenText(dimenSp(t))` is what `\the` writes after
`\dimen0=<t>` (expected/the-dimen.json, "text").

4.3 Where a value is written out (a `\foreach` range's items, a plot's samples written in for its variable), the
corpus shows how TeX Live writes it (expected/foreach.json, tikz-plots.json): match it.

## 3. BibTeX, the plain style

3.1 Entry types and their required and optional fields [BTX §3.1]: article, book, booklet, conference (the same as
inproceedings), inbook, incollection, inproceedings, manual, mastersthesis, misc, phdthesis, proceedings,
techreport, unpublished. Fields [BTX §3.2].

3.2 Cross-references [BTX §2.1, item 3]: a `crossref` field names the database key of another entry, and the
entry "should inherit any fields it's missing from the entry it cross references". BibTeX "automatically puts the
[cross-referenced] entry into the reference list if it's cross referenced by two or more entries that you \cite or
\nocite, even if you don't \cite or \nocite" it. A cross-referenced entry must come later in the database than the
entries that cross-reference it, and nested cross references aren't reliable [BTX §2.1]. How a child then reads in
the plain style (its own fields, or a reference to the parent) is in the corpus (`crossref-*`).

3.3 String macros: `@string` definitions, `#` concatenation, and the month macros (`month = jan`) whose expansion
"depend[s] on how your bibliography style defines" them [BTX §2.1, item 2]. The plain style's month and journal macro
expansions: the corpus decides (`months`, `journals`).

3.4 Ordering, labels, capitalization of titles, name formatting (von, Jr., "and others"), punctuation, the
`\newblock` structure and the `\begin{thebibliography}{<widest label>}` argument are not given in [BTX] for the
plain style: match the corpus's `.bbl` files byte for byte (`expected/bibtex/*.bbl`). The warnings TeX Live gives
are recorded beside them (`expected/bibtex.json`) for reference; the preview's formatter writes the `.bbl` only.
