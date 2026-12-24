# Rill: an R-language mode (R0 design)

*Status: design for review (R0). Author the magma agent, Nov 7 2026. Reviewers: all five lanes. One hardening reviewer covers size (§6), another the engine, Stop, recursion and memory (§8, §5.1, §10), the correctness review files, network and processes (§9), the test review the tests (§7), board the copy. No product code lands before DESIGN CLEAR. After that, code comes in the small phased PRs of §3, each through all five lanes.*

## In plain words

Rill runs R, the statistics language, in Sagebrush: on the command line, in notebooks and Jupyter, and in documents. The first target is the R that students and teachers write: vectors, data frames, factors, summaries, distributions, tests, linear models and plots. Then R Markdown documents (`.Rmd`), then ggplot2, then dplyr.

Rill is new code, written from R's documentation and checked against real R as a black box. It is a Python package that runs on Sagebrush's engine, as the Magma and MATLAB modes do. In the browser, other modes pay nothing: Rill is fetched only when a Rill session starts. (The CLI carries Rill's files, kept lazy and measured, §6.3.)

The feasibility spike (a review evidence folder, branch `spike-r-mode` b7a1a1e7) matched R 4.5.3 byte for byte on 252 of 254 tuned cases, and on 95 of 110 held-out cases at the first attempt. This design turns that prototype into a product. The spike branch is not merged: its code is the starting point for the phased PRs, rewritten into the layout of §4.

## 1. William's decisions (Nov 7 2026, 11:32 AM PST, relayed by the coordinator: "Do it.")

1. **RNG:** "yes, fitting is fine -- doesn't have to be identical". Generators may be fitted to R's outputs; no two-person clean room is needed.
2. **Goal:** "primarily teaching-grade R and presentation for now."
3. **Scope:** "ggplot2/dplyr - yes".
4. **Name and files:** Rill is the name, and Rill claims `.R` and `.Rmd`: "yes we should support Rmd (similar to sagetex and knitr)".
5. **Test data:** recorded R outputs in CI are fine: "that's a lawyer question, but I think the answer is clearly yes as R is fully GPL open source."

## 2. Clean-room rules (standing)

- **Only documentation is read for GPL code.** R and its base packages (stats, graphics, grid, utils, ...), knitr and rmarkdown are GPL; each recommended package states its own licence (most are GPL, a few are not, e.g. boot and KernSmooth list `Unlimited`), so check it before relying on it. (ggplot2, dplyr, tibble, pillar and rlang are listed on CRAN under MIT; check each one's licence at the version read before relying on that, as the next rule says.) For GPL code we read only documentation: the R manuals, help pages (as text, `rhelp.sh`), the CRAN reference manuals, vignettes, and published books and papers. We never read their source code: no C, no Fortran, and no R-level source.
- **The oracle is a black box.** It is R 4.5.3 in VM4 `~/sbm-r` (a review evidence folder). We call functions and record outputs. We never print a function object, and never call `body`, `deparse`, `getAnywhere`, `edit`, `fix`, `page` or `View` on one. Inspecting data is fine: `.Random.seed`, `sprintf("%.17g", x)`, `write.csv(dataset)`, `ggplot_build(p)$data`.
- **The oracle is x86-64 Linux R.** Some of R's arithmetic uses the x87 80-bit extended precision there. An R on Apple silicon has no 80-bit type and can answer differently, so expected outputs are recorded on x86-64 only, and Rill models the x86-64 results, except where section 14 lists a difference.
- **Our words, our code.** Help text is never copied into our docs, our docsearch index or our messages. Error and warning texts that R prints, and output layouts, are reproduced as observed behaviour; this is interoperability, as MATLAB mode reproduces MATLAB's.
- **Permissively licensed source may be read and ported, with attribution.** William decided this on Nov 30 2026: "Yes, definitely relax that rule, with of course correct attribution to any package where we look at the code". He confirmed at 2:29 PM PST that it covers test data too.
  - It covers MIT, BSD and Apache-2.0 packages and reimplementations, for example ggplot2, dplyr, tibble, reticulate, miniR and go-embedded-r.
  - Before anyone opens a file, check that package's licence (the DESCRIPTION `License` field and its LICENSE file) at the exact version read.
  - A ported file's header names the package, version, licence and copyright holder, and the repository's licence notices get an entry.
  - Everything GPL stays a black box, used only through its docs and the oracle. That means base R and its base packages (stats, graphics, grid, ...), every GPL recommended package, knitr, rmarkdown, and R reimplementations derived from GNU R (Renjin, FastR, webR).
  - Running a GPL package as the user's own code is fine (§16). Our agents never read its source to build Rill.
- **Codex writes code only as reviewed patches.** A Codex job returns a patch and a report and pushes nothing. It must pass the clean-room check (no GPL source viewed by any route), and the track's owner signs off and opens the PR.
- **Each oracle-derived algorithm records its provenance in its PR**, as the RNG section of the spike report does: what was observed, and what was fitted. For example: the RNG seeding and generators, `pretty()`, `format.pval`, and the column-header rules.
- **Dataset values come with their published sources** (§5.6).

## 3. Scope and phases

The order is least complex first, and each phase is useful on its own. A phase is several PRs of at most about 1,500 product lines each. Each PR carries its corpus cases (§7), passes all five lanes, and lands before the next one builds on it.

| Phase | What | Done when |
|---|---|---|
| **A1 Core** | The package skeleton (§4); the full R grammar; the evaluator: promises, environments, R's three-pass argument matching, closures, replacement functions, `UseMethod`/`NextMethod`/group generics, conditions (`stop`, `warning`, `tryCatch`, `withCallingHandlers`, `on.exit`); the printing core (vectors, named vectors, factors, lists, matrices, data frames, `str`); `sagebrush --rill`, `.R` files, and the REPL with continuation (`_rill.is_incomplete`). Also in A1: the final lazy-group routing and budget names (§6.1), §8's Stop, transaction, recursion and memory invariants, and §9's host permission pins and escape negative controls | The language and printing corpus is exact; §6.5's, §8's and §9's pins pass |
| **A2 In the product** | The mode registry (§5.1, its own no-behaviour-change PR first) and Rill in the notebook, the Jupyter kernel (`--mode rill`), boards, the web worker as a lazy group (§6), completion and docsearch (our own one-line summaries) | A notebook cell runs R; other modes' bundles are unchanged |
| **A3 Base and stats** | About 300 functions: vectors, strings, regex, factors, `table`, apply family, `Reduce`/`Map`, dates, data frames (`merge`, `aggregate`, `subset`, `with`, `transform`), summaries, distributions (d/p/q/r for the common families), the RNG (fitted, §5.4), `read.csv`/`write.csv` through the file gate (§9), the `datasets` values | The intro-stats corpus is exact |
| **A4 Models and tests** | `lm`/`glm` with `model.frame`, NA handling and interactions; a pivoting QR, with aliased coefficients as `NA`; `summary`, `anova`, `aov`, `TukeyHSD`, `predict` (intervals), `confint`; t/chi-squared/prop/binom/cor/wilcox/shapiro tests | The models corpus is exact |
| **A5 Base graphics** | `plot`, `hist`, `boxplot`, `barplot`, `lines`, `points`, `abline`, `legend`, `curve`, `qqnorm`/`qqline`, `par(mfrow)`, on Sagebrush's SVG renderer (§5.5) | The computed values match R; the SVG descriptions are snapshot-tested |
| **B `.Rmd` documents** | knitr-like chunks in a source-and-preview editor on the LaTeX editor's code-item model (§5.7); inline `r expr`; chunk options; render to HTML first, then to PDF through Sagebrush's LaTeX pipeline (William, Nov 7: "PDF (via our LaTeX)"). Also `\rill{}`/`rillcode`/`rillblock` in `.tex`, the same model as `\matlab{}` | A teaching handout knits; William's "similar to sagetex and knitr" |
| **C ggplot2** | The grammar: `ggplot`, `aes`, the common geoms, stats, scales, facets, themes, `labs`; rendered on the same SVG renderer | `ggplot_build`-style data matches R (§7.3) |
| **D dplyr** | Verbs (`filter`, `select`, `mutate`, `summarise`, `group_by`, `arrange`, `join`s); the `|>` and `%>%` pipes; tidy evaluation for the verbs' data masking; tibble printing | The dplyr corpus is exact, including `# A tibble:` printing |

Performance work (§10) goes into whichever phase needs it, with measurements in that PR.

**Not in scope now:**
- compiled CRAN code: Rcpp, `.Call`/`.C`/`.External` and `dyn.load` (pure-R CRAN packages come later, as §16 describes);
- S4 and R5 classes, until a teaching need or a pure-R package needs them (R6 is plain R code: §16's milestones);
- `.Rnw` (knitr's LaTeX form);
- shiny.

## 4. Where the code lives

**The interpreter.** It is a Python package in `lib/_rill/`, run by the engine. The spike was flat files; the package replaces them, and each module is imported on first use:

| Module | Contents |
|---|---|
| `_rill/__init__.py` | `run(src)`, `run_cell`, `is_incomplete`, the session |
| `_rill/lex.py`, `parse.py` | The lexer and Pratt parser (R's operator table from `?Syntax`) |
| `_rill/values.py` | Vectors, lists, attributes, NA, coercion |
| `_rill/eval.py` | The evaluator: promises, environments, matching, S3 and conditions |
| `_rill/fmt.py` | `formatReal` and the print layouts; `deparse` |
| `_rill/base/*.py` | Base builtins, by family |
| `_rill/stats/*.py` | Summaries, distributions, the RNG, tests, models |
| `_rill/graphics.py` | Base graphics on `lib/_graphics.py` |
| `_rill/datasets.py`, `_rill/data/**` | Dataset loader (`rill-more`) and the values payload (`rill-data`), loaded on first reference (§5.6) |
| `_rill/rmd.py` | Chunk parsing, chunk options, the knit driver (phase B) |
| `_rill/ggplot2/*.py` | Phase C |
| `_rill/dplyr/*.py`, `_rill/tibble.py` | Phase D |

**The TypeScript side** is thin:
- `src/rill.ts`: the file-type and REPL hooks, `is_incomplete` through the engine;
- `src/rill-complete.ts`: completion;
- the mode registry entry (§5.1);
- `web/latex/cells.ts`: Kinds `rill`, `rillcode` and `rillblock` with `LANG` "rill" (phase B);
- the `.Rmd` editor (phase B, §5.7).

**Tests:**
- `rill-tests/<area>/test_<n>.R` with recorded `.out.json` files and `PROVENANCE.json` (§7);
- `test/rill-corpus.test.ts`, which replays the corpus;
- `test/rill.test.ts`, for host behaviour: the REPL, the kernel, Stop and the gates.

## 5. Design details

### 5.1 A mode registry instead of a fifth copy

Today a mode's name is a string union repeated in 32 files: 9 under `src/` and 23 under `web/`, for example `Mode = "sage" | "python" | "magma" | "matlab"` in `src/kernel.ts`, `src/reactive-session.ts`, `web/notebook/types.ts` and `web/latex/cells.ts`. The copies are deliberately not uniform: the kernel's `Mode`, the CLI's `ReplMode`, board modes, worker modes and offline items admit different sets.

A2 first adds `src/modes.ts`, in its own PR with no behaviour change, landed before the Rill row:

- **Pure data.** It holds names, labels, extensions, kernel `language_info` and the worker flag name. It imports no mode implementation, so it adds nothing to any bundle that doesn't already need those strings.
- **Hooks by reference.** Hooks (completion, `is_incomplete`, translation) are identifiers that each host resolves itself through its own lazy dynamic import. The shared table never holds code.
- **One subset per consumer.** Each consumer derives an explicit subset (`KernelMode`, `ReplMode`, `BoardMode`, `WorkerMode`, `LatexLang` and so on) instead of using one universal union. A mode a consumer doesn't support stays out of its subset.
- **Pins:**
  - today's defaults;
  - the serialized board schema;
  - the kernel and CLI specs and their error strings (for example `--mode must be sage, python, magma, matlab or all`);
  - the lazy-import and bundle boundaries (no new eager import; size unchanged).

Rill is then one row, plus its membership in the subsets that support it.

Rill's kernel `language_info`: name `R`, file extension `.R`, mimetype `text/x-r-source`, codemirror mode `r`, pygments lexer `r`. Its label in menus is "R (Rill)".

### 5.2 Files

- `.R` and `.r` run in Rill: `sagebrush file.R` behaves like `Rscript file.R`, and the editor opens them as code.
- `.Rmd` opens in the Rmd editor (phase B).
- `sagebrush render doc.Rmd [--to html|md]` knits on the command line (phase B).
- `.RData` and `.rds` are not read at first: their format is undocumented, so supporting them would mean fitting it from outputs, which is out of scope until there's a need.

### 5.3 Printing

Printing is most of what "feels like R". The spike's algorithms are exact for the common layouts. These were measured, not guessed:
- common significant digits, fixed or scientific with `scipen`;
- the column layouts and `[k]` labels;
- `printCoefmat`, `print.htest`, `print.summaryDefault` with its `zapsmall(digits + zdigits)` step (documented in `?summary`);
- `deparse` line breaking.

The remaining tail, from the spike report's held-out misses, is scheduled in A1/A3: 2-D table headers, `str()` truncation, `summary(data.frame)` header centring, wide-frame wrapping and `options(digits)`. Each rule is pinned by recorded outputs before it is implemented, and its derivation is noted in the PR.

### 5.4 Random numbers

- `set.seed`, `runif` and `rnorm` are bit-identical to R's default kinds (`lib/_rill/rng.py`, `rill-tests/rng/test_2.R`), fitted from `.Random.seed` and the draws:
  - **Seeding:** $s \equiv$ seed mod $2^{32}$, 50 rounds of $s \leftarrow 69069\,s + 1$, then 625 more, each giving a word; the first word is replaced by the position 624. `.Random.seed` is `c(10403, position, 624 words)`.
  - **Uniforms:** a 32-bit Mersenne-Twister output times $2^{-32}$, on the runtime's MT19937 (`src/runtime/numpy_random.ts`, NumPy's legacy generator). A 0 is moved to half of $1/(2^{32}-1)$, as R rounds it.
  - **Normals (Inversion):** $\Phi^{-1}(u/2^{27})$ with $u = \lfloor 2^{27} u_1 \rfloor + u_2$, through Rill's `qnorm`.
  - **State:** read from the global environment's `.Random.seed` before each call's draws and written back after, so saving and restoring it replays a stream. R's warnings for an invalid `.Random.seed` are kept. Another kind's code is refused, and so is a position R reads outside the state.
  - **`sample` and `sample.int` (Rejection):** an index below $n$ takes $\lfloor b/16 \rfloor + 1$ uniforms for $b = \lceil \log_2 n \rceil$ bits, each giving 16 bits ($\lfloor 65536\,u \rfloor$), masked to $b$ bits and drawn again while not below $n$. ($\log_2 n$ is taken in doubles, so just past $2^{49}$, $2^{50}$ and $2^{51}$ $b$ is one less.) A fractional population is truncated; R doesn't truncate one over $2^{31}-1$, or over $10^7$ with at most half drawn, and Rill refuses those. Without replacement, each draw is from the population left, and the last element moves into the drawn one's place. A population over $10^7$ with at most half drawn draws indices again while already taken. Under the Rounding sample kind (kept from `.Random.seed`), the index is $\lfloor n\,u \rfloor$. `prob =` is the next PR.
  - **Kinds:** `RNGkind()` reports the session's kinds, which are kept when `.Random.seed` is removed and reset by an ignored one. Changing a kind is refused.
  - **Unseeded streams** are seeded from 32 bits of Sagebrush's `random` module (the gate `import:random`): true entropy, or a reactive notebook cell's seed, so a rerun repeats. R seeds from the clock, which Rill doesn't read.
- Per William's decision 1, `sample` (rejection sampling), `rbinom`, `rpois`, `rexp`, `rgamma`, `rbeta`, `rt` and `rchisq` are fitted to R's outputs where we can. Where a generator isn't matched yet, it is a correct generator of the right distribution, and the PR says it isn't R's stream.
- Each generator lists its status in `rill-tests/RNG.md`.
- Draws are Python today, about 17 µs each; §10 moves them to a native generator.

### 5.5 Graphics

Base graphics and ggplot2 draw with `lib/_graphics.py`, Sagebrush's own SVG renderer (PLOTTING.md): deterministic, with an `aria-label` description, files without a browser, and the notebook's display protocol.

Fidelity is about **values, not pixels**. R's computed numbers are compared against the oracle: `hist(plot = FALSE)` breaks and counts, `boxplot.stats`, `density()`, `pretty()` tick positions, and `ggplot_build(p)$data` for ggplot2. Our SVG descriptions are snapshot-tested. We don't copy R's default look; we follow its layout rules where they're documented (`?par`).

### 5.6 Datasets

The values of the teaching datasets are taken through `write.csv` on the oracle: `mtcars`, `iris`, `ToothGrowth`, `PlantGrowth`, `airquality`, `faithful`, `cars`, `women`, `chickwts`, `InsectSprays`, `sleep`, `trees`, `warpbreaks`, `precip` and `Titanic`, plus more on request.

They are stored compactly (columns, factor levels, row names) in a lazy data module that is loaded on first reference to a name. Each dataset's published source is listed in `lib/_rill/DATASETS.md`, from its help page's Source section, in our words. Each new dataset is checked for its source before it is added.

### 5.7 `.Rmd` documents (phase B)

William: "similar to sagetex and knitr". An `.Rmd` is a source document whose chunks run and whose outputs are woven into the rendered result. That is the LaTeX editor's model (`web/latex/cells.ts` and friends):
- code items with stable identities across edits;
- outputs cached by (kind, code hash, ordinal);
- run, Shift+Enter, Stop;
- a live preview.

The Rmd editor reuses that machinery with Markdown in place of TeX:
- **Items:** ```` ```{r label, opt = value} ```` chunks and inline `` `r expr` ``. One Rill session per document, chunks in order, as knitr runs them.
- **Chunk options, first set:** `echo`, `eval`, `include`, `results` ("markup", "asis", "hide"), `message`, `warning`, `error`, `collapse`, `comment` (default `"##"`, as knitr prefixes output lines), `fig.width`, `fig.height`, `fig.cap`, `label`. An unknown option is kept and reported; it is never silently ignored. Options that would select another engine, a hook, a renderer or a destination are refused, and the chunk doesn't run (§9, RILL-SEC-2).
- **YAML front matter:** `title`, `author`, `date` and `output` (`html_document` first, then `pdf_document` through Sagebrush's LaTeX pipeline, which William chose as the next output on Nov 7; slides such as `beamer_presentation` later). It is read by a closed grammar, as `web/notebook/myst-head.ts` reads MyST's.
- **Preview and render:** HTML through `web/markdown.ts`, with its sanitiser and `remote: false`. Plots are inline SVG.
- **Also:** "Open as notebook", which makes a notebook copy, as MyST `.md` files have today.

knitr's exact output text (the `##` prefixes, code fences, figure markup) is recorded from the oracle once knitr is installed there as a black box (§12, question 1).

### 5.8 ggplot2 and dplyr (phases C and D)

**ggplot2** is a Python implementation of the grammar on `_graphics.py`: layers, stats, scales, coordinates, facets, themes. It is tested on built data (§7.3) and SVG descriptions. Its API surface comes from the CRAN reference manual and the ggplot2 book; we read no source.

**dplyr** needs:
- data masking for its verbs, a second evaluation mode on top of R's promises. It is scoped to the verbs' argument evaluation and is not a general rlang;
- `group_by` grouping metadata;
- tibble printing (`# A tibble: n × m`, type abbreviations, truncation), which is its own printing layer, pinned by recorded outputs.

`library(ggplot2)` and `library(dplyr)` attach our implementations. `library(other)` gives R's own error for a missing package (its exact text, quotes included, recorded from the oracle in the phase PR).

**One package registry** (`lib/_rill/packages.py`, in Rill's start) is what `library()` and `require()` attach from. Loading and attaching, and the builtins themselves, are `lib/_rill/library.py`, in rill-more and imported at the first `library()`, so Rill's start carries only the registry:
- `register(name, load, depends=(), startup=None, conflicts=None, version=None)` names a package and its loader: a function in Rill's code that imports the package's `_rill` module with a plain relative import and returns it. Rill imports no module by a computed name. Nothing is imported until the package's first `library()`.
- The module exports `ENTRIES` (its builtins), and optionally `OBJECTS`, `FORMALS`, `CHECKS` (preflights) and `METHODS` (S3 methods, registered when the package loads).
- Attaching puts the package's names on the session's search path, newest first. A global still comes first, and the package comes ahead of the default packages (base's special forms too), which gives R's masking.
- A package's functions are the session's builtins `pkg::name`. So a function saved before a mask keeps its identity, and a masking function never inherits the masked one's formals or preflight.
- What attaching writes, as R writes it:
  - `Loading required package: x` for each dependency it attaches, unless `quietly = TRUE`;
  - the package's `startup` text, a string or a callable that receives the session;
  - its `conflicts` report, a callable, unless `warn.conflicts = FALSE`. What a package masks depends on what is attached already.

  `suppressPackageStartupMessages()` drops all three.
- A dependency that isn't registered gives R's `required by` error. A package whose startup fails is left unattached.
- `library()` and `require()` force each argument only when R does. They run as evaluator callbacks, never as a nested evaluation.
- R's default packages are attached from the start. `library()` of one of R's other base packages (`tools`, `grid` and the rest) is refused, not given R's missing-package error. `install.packages` explains that Rill provides base, stats, graphics, utils, datasets, ggplot2 and dplyr built in.

### 5.9 Environments (R-80 item 1)

Rill's environments (the best-80% plan's R item 1, part 1): new.env, local, assign, get, get0, mget, exists' and
ls' and rm's envir, delayedAssign, list2env, as.environment, as.list and eapply of an environment, parent.env,
parent.frame, environmentName, is.environment, globalenv, emptyenv, baseenv, topenv, nargs, and $ and [[ on an
environment, as R 4.5.3 gives them (rill-tests/env/test_3.R).  Recorded from R as a black box.

An environment is an REnv: the global one has no frame; new.env() and the others make an eval.EnvFrame, in a
closure frame's shape, so lookup, <- and <<- inside local() and closures made there walk it as they walk a
function's frame.  base's environment and the empty one are values.SpecialFrame singletons: names can be looked up
through them here (the empty one has none), but no code is evaluated in an environment whose parents end at one.

The order of an environment's names, which as.list(), eapply(), names() and ls(sorted = FALSE) give:
- A function's frame and an environment that isn't hashed (new.env(hash = FALSE), and list2env() of 100 elements or
  fewer) list the newest binding first; a function's formals come last, in their order.
- A hashed environment (new.env(), the global environment, an attached object's, list2env() of more than 100
  elements) lists its names in the order they were made (a repeated name's values, in as.list() and eapply(), with the newest
  first, as get() finds it).  This is Rill's own and differs from R's: "If sorted = FALSE
  the order is arbitrary, depending if the environment is hashed, the order of insertion of objects, ...." (?ls), "the
  list is in no particular order" (?as.list), "the order of the names is arbitrary" (?names), "Note that the order of
  the components is arbitrary for hashed environments" (?eapply).  A program that needs R's results to match sorts them:
  ls(e), as.list(e, sorted = TRUE).  env.profile() isn't there.
- as.list() and eapply() force the promises of a hashed environment.  With two or more whose order could show (a call
  that isn't known to write and change nothing), they are refused.

The search path: a position or an entry's name (as.environment(), pos.to.env(), pos and where) is the global
environment, an attached object's own environment (its bindings are the map lookup reads), or a marker for a
package's, which has a name and a parent but whose bindings are refused.  A name an
attached list repeats is kept as often as R keeps it: ls() lists each, and
rm() uncovers the value before.  Once names are added to it and it has more than 24, as.list(), eapply() and
attach() of it are refused: R can give the older value there.  searchpaths() puts R's own packages in R.home()'s library, a fixed constant, and is
refused with any other package attached.

A promise is forced in its own environment, without the data of a with() around the lookup that forces it; only an
argument of a builtin called inside with() sees that data (eval._DataPromise).  A function of the user's called there,
a method too, sees the variables of where it was made and not the data's; its arguments, written among the data,
see the data wherever they are forced (eval._ScopedPromise).  Refused: a function made there, and parent.frame() of one
called there, whose environments would be the data's own.  A return(), break or next written in an argument belongs to
the data it is written among, not to a with() in which it is evaluated later.  x <<- v in a dplyr verb starts at the
function the verb is called in; .env, which hides a variable of that name in a verb, is refused.

Code evaluated in an attached object's environment finds names past it as R does, never in the global environment:
where Rill's lookup, along the whole search path, may find a name R's wouldn't, it is refused, and once the object is
detached only base's names are past it (base_names.py).  <<- and assign(inherits = TRUE)
past the global environment change the first attached object's copy that has the name (Session._past_global); a
package's and base's names are locked.  A call that finds
a name bound to a promise there forces it, and a function there named as syntax ("(", "if") is the one called.
as.environment(-1) is where the innermost function running was called from, R's own closures included: an
argument R forces in the function's own frame is known, and one inside tryCatch(), try(), local() or
suppressWarnings(), or in a tryCatch() handler, is refused.

Refused, among others: environments that aren't new.env()'s, the global one, base's, the empty one, an attached
object's or a function's, printing an environment R prints by its address, and code evaluated in an environment whose parents end at base or the empty environment.

Memory (design section 8.5): every result that holds one element per binding is reserved before it is built.

## 6. Lazy loading and size (the hardening review)

### 6.1 Final group routing, from A1's first `_rill` file

The routing lands in A1's first PR, with the first `lib/_rill/` source, so later phases never rename or remove a bundle. A later split would read to the gate as a forbidden removal. `web/lib-chunks.mts` changes:

- **The start.** `rill` joins web/build.ts's `STARTS` (`["--rill", "-c", "1"]`) and `START_ORDER`, **after** the existing modes. `groupOf`'s start loop checks it last (`sci`, `sage`, `matlab`, `magma`, then `rill`), so a file another start already uses stays in core, sci or sage: Rill never takes a shared file. `manifest.modes.rill` is built like the others.
- **Path rules**, before the generic `mod-` fallback, so no `lib/_rill/**` file ever becomes `mod-rill`:

  | Path | Group |
  |---|---|
  | in Rill's start recording | `rill` |
  | `_rill/ggplot2/**` | `rill-ggplot2` |
  | `_rill/dplyr/**`, `_rill/tibble.py` | `rill-dplyr` |
  | `across`, `pick`, `if_any`, `if_all`, `where`, `cur_column`, `group_modify`, `group_map` and `group_walk`: `_rill/dplyr/across.py` | `rill-dplyr-more` |
  | the dataset payload, `_rill/data/**` | `rill-data` |
  | base graphics, `_rill/graphics.py` | `rill-graphics` |
  | legends, matrix, factor, table, formula and quantile plots, `_rill/plots.py` | `rill-plots` |
  | vector operations (sort, order, which, range, cumsum, `%in%`, any, all, gl): `_rill/vecops.py`, `_rill/gl.py` | `rill-vectors` |
  | text functions and regular expressions (grepl, sub, gsub, strsplit, strtoi, chartr): `_rill/textfns.py`, `_rill/regex.py`, `_rill/rxfollow.py`, `_rill/rxread.py`, `_rill/rxsame.py` | `rill-text` |
  | `seq` and `rep` in full, and the rare forms of `stop`, `[[`, `complex` and lengths: `_rill/seqs.py`, `_rill/rare.py` | `rill-seqs` |
  | distributions and random numbers (`dnorm`, `pt`, `qf`, `rnorm`, `runif`, `sample`, `set.seed`): `_rill/_distmath.py`, `dist.py`, `rng.py` | `rill-dist` |
  | grouping (split, tapply, by, ave, rowsum, interaction), `_rill/group.py` | `rill-group` |
  | what works on data frames (cbind, rbind, merge, stack, expand.grid, `[<-`, within, all.equal): `_rill/dfbind.py`, `dfops.py`, `dfassign.py`, `merge.py`, `alleq.py` | `rill-df` |
  | tables and margins (their parts, `[<-`, sort, addmargins, aperm, sweep, scale, xtabs, ftable): `_rill/tablefns.py`, `margins.py`, `ftables.py` | `rill-tables` |
  | attributes and S3 classes: `_rill/attrs.py`, `marks.py`, `methcall.py`, `printing.py`, `replace.py`, `s3.py` | `rill-s3` |
  | calls and frames (`match.arg`, `match.call`, `on.exit`, `sys.*`, `Tailcall`, `Exec`): `_rill/callfns.py`, `_rill/sysframes.py` | `rill-calls` |
  | calls, symbols and expressions as values, `eval()`; errors, warnings and messages, their handlers and their calls' text: `_rill/language.py`, `evalenv.py`, `conditions.py`, `errors.py`, `deparse.py`, `jumps.py`, `messages.py`, `tries.py`, `warnings.py` | `rill-language` |
  | lists as operands and as data frame columns: `_rill/listops.py`, `_rill/framecol.py`, `_rill/listassign.py` | `rill-lists` |
  | everyday functions, each at its first call (`union`, `noquote`, `combn`, `rle`, `row`, `strtrim`, `kronecker`, `write.csv`): `_rill/arrayfns.py`, `_rill/combn.py`, `_rill/everyday.py`, `_rill/moretext.py`, `_rill/noquote.py`, `_rill/onneed.py`, `_rill/runs.py`, `_rill/setops.py`, `_rill/tri.py`, `_rill/writetab.py` | `rill-everyday` |
  | timings (`system.time`, `proc.time`, `Sys.sleep`): `_rill/timing.py` | `rill-timing` |
  | any other `_rill/**` | `rill-more` |

- **Offline ownership.** `web/offline-inventory.mts` `MODES` gains `{ id: "rill", title: "R (Rill)", prefix: "rill", needs: ["python"] }`. Because every Rill group is named with the `rill-` prefix, the Rill item owns them all, and none falls into "Other Python modules". If a measured start closure turns out to import scientific modules, `needs` names them, and the PR says why.

### 6.2 Budget rows and markers

- **New bundles.** A genuinely new measured bundle is authorized by its new `budgets.json` row. Only rows that are actually measured are added:
  - `rill.src` and `rill.pre` (the start is precompiled);
  - `rill-more.src`, plus `.pre` only if the build makes one; it doesn't for files no start compiles;
  - `rill-vectors.src` and `.pre`: no start fetches it, but it is compiled ahead (`LATER` in `web/build.ts`), since compiling it took most of the first `sort()`'s 90 ms;
  - later each family's `.src` (`rill-ggplot2`, `rill-dplyr`, `rill-dplyr-more`, `rill-data`, `rill-graphics`, `rill-plots`, `rill-vectors`, `rill-seqs`, `rill-dist`, `rill-group`, `rill-df`, `rill-tables`, `rill-s3`, `rill-calls`, `rill-lists`, `rill-language`, `rill-everyday`, `rill-timing`, `rill-text`).
- **Growth of existing rows** (the CLI's `lib.gen.js` and `pyjs.cjs`, the TypeScript wiring, and every later increment to a Rill row) is authorized by tight `.growth` markers. They are measured with the exact pull_request gate (Node 24.22.3, bun 1.4.4, equal-length paths) against current master.

### 6.3 The CLI pays from A1, so it is measured and kept lazy

The plain words say "in the browser, other modes pay nothing", and that limit to the browser is deliberate. The CLI embeds Rill's files from A1, so every CLI download and install carries them, and an unchanged embedding could slow a cold Python or Sage start.

- **Plan:** extend `scripts/lazy-lib.mjs` from one shared gzip blob (pathlib's, today) to **keyed family blobs**:
  - one for pathlib, as now;
  - one for Rill's start files;
  - one each for `rill-more`, `rill-ggplot2`, `rill-dplyr`, `rill-data`, `rill-graphics` and `rill-plots`.
- **Effect:** each blob is decoded only by the first import of a module in it. A pathlib import then never decodes Rill, and a Python or Sage start never decodes any Rill blob; they pay only the installed bytes.
- **When:** this goes in A1, with the CLI's lazy-module guard (`web/test-cli-lazy-lib.mjs`) extended to the new families. If the measured cost of the single-blob approach is accepted instead, A1 says so with the numbers.

### 6.4 What each phase reports

Every Rill PR's SIZE packet reports, against current master:
- `lib.gen.js`, `pyjs.cjs`, and the packaged install/download (npm pack) bytes;
- cold start of Python, Sage and Rill on the CLI;
- browser stored and Brotli transfer bytes per Rill row (`rill.src`/`.pre`, `rill-more.src`, each family);
- the remaining headroom under the offline caps (`OFFLINE_CAPS` files, stored, transfer, max entry).

**No aggregate estimate stands in for these.** The spike's numbers (about 250 KB of source for its slice; an import of about 130 ms over the engine's start) are only a starting point.

**First-use target.** The target covers the full first use: download, decode, compile and import. A Rill session's first cell, measured cold in the browser (empty cache, the CI network profile) and on the CLI, must stay within 1.2× of MATLAB mode's first cell measured the same way, or the PR explains the difference. Each later family's first import is measured the same way.

### 6.5 Pins (A1, extended per phase)

- Synthetic path-to-group cases for every rule in §6.1, including a shared file that stays in core, sci or sage.
- No other mode's start or `manifest.modes` entry includes a Rill group.
- A Rill start fetches only its start group and its declared dependency groups.
- The first import of a ggplot2, dplyr or dataset module fetches only that family's group.
- The preload intent follows `modes.rill` (`web/preload.ts`).
- The offline inventory owns every group exactly once and stays under its caps.

## 7. Tests: a corpus of recorded R outputs (the test review)

### 7.1 The corpus and its oracle

**Layout:**
- `rill-tests/<area>/test_<n>.R` hold cases, several per file, separated by `#-- <id>` lines.
- `rill-tests/<area>/test_<n>.out.json` holds each case's recorded stdout, stderr and exit status.
- `rill-tests/PROVENANCE.json` records the oracle.

**Recording.** `rill-tests/run.py --regen` is the **only** writer of `.out.json` files (T6). It runs on VM4 over ssh: one fresh `Rscript --vanilla -` per case, never in CI.

**The oracle's environment (T1)** is pinned and recorded from inside each run:
- the recording sets `LC_ALL=C.UTF-8`, `TZ=UTC`, and `options(width = 80, digits = 7, scipen = 0, OutDec = ".")` at the start of every case;
- a preamble prints `R.version.string`, `R.version$platform`, `Sys.getlocale()`, `Sys.timezone()`, those options, and (phases B–D) `packageVersion()` of every package used.

`PROVENANCE.json` holds that record, the oracle's path and the `run.py` revision, and, for each `.out.json`, its sha256.

**Oracle bumps.** A new R or package version re-records **everything** in one PR. The PR shows the diff of the outputs, updates `KNOWN.json` (§7.3), and states the new provenance; no partial re-recording is allowed.

**Replay pins the same environment.** Rill runs every case with the recorded options and locale, and `TZ=UTC` for dates. `test/rill-corpus.test.ts` fails if `PROVENANCE.json` is missing or incomplete, or if an `.out.json` hash doesn't match its provenance entry (T6: a hand-edited output is caught).

### 7.2 What is compared (T2)

For each case, the comparison covers three things, byte for byte:

1. **stdout.**
2. **The exit status.**
3. **The condition lines on stderr.** These are all of `Error …`, `Warning message(s):`, the numbered warning lines, `In f(…) :` lines, and `message()` output, with their text. The only normalization is dropping Rscript's final `Execution halted` line. R prints warnings on stderr, so a mutant that drops or changes a warning or a message fails a case.

### 7.3 Known differences, enforced both ways (T3)

`rill-tests/KNOWN.json` is machine-readable. Each entry holds a case id, a reason class (`layout-undocumented`, `rng-stream`, `lapack-rounding`, `not-implemented`, `loop-order`, `internal-call`, `file-safety` for the deliberate file deviations of §14, `zero-sign` for the sign of a zero quantile there, …), one line of reason, and the sha256 of **our** current output for that case.

A listed case still runs, and the test checks two things:

- **Our output still matches its recorded hash.** A regression inside a known difference is therefore visible, and updating the hash needs `--update` (T6).
- **It still differs from the oracle.** If it has become exact, the test fails with "remove from KNOWN.json", so a case leaves the list only by becoming exact.

### 7.4 Held-out files you can check (T4)

Each phase's held-out file is committed **with its recorded `.out.json` and sha256**, in a small PR that lands before the phase's first code PR. The phase-end score names that commit.

No held-out case is edited after code starts: a needed fix becomes a new, visible case. The scored first-attempt figure, like the spike's 86%, is reported against exactly the committed hashes.

### 7.5 Cost and CI budget (T5)

William's rule is PR CI of at most 10 minutes, with no raised timeouts.

**Per-case cost.** The spike measured about 0.6 s of engine start per CLI process, and 10–60 ms per case in-process. One process per case (364 cases now, thousands by phase D) wouldn't fit.

**Batch runner:**
- `test/rill-corpus.test.ts` starts **one CLI process per case file** and runs each case in a **fresh Rill session** inside it: a new global environment, options reset to the pinned set, the RNG unseeded, warnings cleared, connections and devices closed.
- Fresh-session equivalence is itself pinned. A fixed 5% subset of cases (chosen by id hash) also runs one process per case, and must give identical results.

**Shards:**
- The corpus is split across `test/rill-corpus-{1..8}.test.ts`, each a fixed partition of the case files by filename hash, so the 5 `node-tests` shards spread it.
- Budget: each partition at most 45 s of wall time on CI's runners, and at most 3 min summed. The A1 PR gives measured numbers.
- A phase that would pass the budget splits further, or asks for a dedicated path-selected `modes (rill)` group. That needs a workflow-file change, which agents never push, so it would go to the coordinator and William.

**Path selection.** `scripts/ci-paths.mjs` maps `rill-tests/`, `lib/_rill/` and `src/rill*.ts` to the node suite. The node suite already runs on most PRs, which is why the budget above is strict.

### 7.6 Our own snapshots (T6)

SVG-description snapshots (§5.5) and `KNOWN.json`'s hashes are **ours**: they pin behaviour, they don't verify it.
- They change only through an explicit `--update` run that the PR states.
- They never change silently in the same commit as the code they pin.
- `.out.json` files come only from the oracle, through `run.py --regen` (checked by the provenance hashes in §7.1).

### 7.7 Plots, documents and generators

- **Graphics:** R's computed values (§5.5) are corpus cases; our SVG descriptions are snapshots (§7.6).
- **ggplot2:** `ggplot_build(p)$data` and `layer_scales` outputs, printed by the oracle.
- **Rmd:** knitr's markdown output for each test document.
  - Its normalization is stated before recording and recorded in the provenance (S2): version banners, figure paths, timestamps.
  - It is compared against our knit's markdown, normalized the same way.
- **Generators not on R's stream yet** (S1): each gets a deterministic distribution pin with a fixed seed and sample size. The pin checks the first four moments against the distribution's, within stated bounds, and bounds the Kolmogorov–Smirnov statistic, so "a correct generator of the right distribution" is pinned, not only listed.

### 7.8 Mutants

- The test review's mutant runs apply per PR, as for every lane.
- Each PR lists the rules it adds, so mutants map to cases.
- A mutant counts as killed only by the **visible** corpus or host tests; a held-out-only kill doesn't count (S3).

## 8. Stop, recursion and memory (the hardening review)

Rill is Python on the engine, so it inherits Sagebrush's interrupt model (design/reading-rust.md §10). Stop sets the shared flag, and compiled Python loops test it every iteration. R's `for`, `while` and `repeat`, the apply family, and every builtin's loop are such loops. Rust engine calls check through `sagebrush_interrupt::check()`.

A1 establishes the invariants below, with their pins, before A2 starts.

### 8.1 Conditions never swallow Stop

`tryCatch`, `try`, `withCallingHandlers`, `suppressWarnings` and `suppressMessages` catch only Rill's own condition classes: R errors, warnings, messages, and conditions created by `simpleCondition`/`signalCondition`. The implementation catches those Python classes by name. **No bare `except`, and no `except BaseException`/`Exception` around R code.** A census script fails the build on any.

`KeyboardInterrupt` (Stop) and `SystemExit` always propagate. R's own `interrupt` condition class is not offered to handlers, a documented difference: in R, `tryCatch(..., interrupt =)` can catch Ctrl-C.

### 8.2 `on.exit`: a stack per frame, run once, in order

- **The stack.** Each closure frame keeps a list of `on.exit` expressions; `add = TRUE` appends, and `after = FALSE` prepends, as R documents in `?on.exit`. When the frame exits (normal return, R error, or Stop), the list runs once, in order, from one `finally` in the frame's exit path. The list is taken from the frame before it runs, so no handler can run twice.
- **A handler that raises an R error** stops that frame's remaining handlers, and the error replaces the frame's outcome, as R does. Its text and order are recorded from the oracle in A1.
- **A second Stop during a handler** stops the remaining handlers, and Stop propagates. The interrupted frame's handlers are never resumed.
- **State.** Variables bound before Stop are kept, as in the other modes.

### 8.3 Replacement is transactional

A replacement (`x[i] <- v`, `names(x) <- n`, `df$col <- v`, `attr(x, "a") <- v`) runs in two parts:

1. **Prepare.** It evaluates every index, the value, each coercion and the result's shape, and builds the plan, all before any session-visible object changes.
2. **Publish.** It publishes the result in one step that no interrupt check can split.

The publish step takes one of two forms:

- **Multi-element replacements stage privately.** They build the new value in private storage, then rebind the target name, which is one environment store with no loop and so no interrupt check inside. Stop during staging leaves the old value byte for byte.
- **The in-place fast path is a single element.** `x[i] <- scalar` on an *unshared* vector (§10) stores one slot, again one store. Nothing larger is ever mutated in place, so the fast path never exposes a partial update. This is the case that matters for loops: it removes the $O(n^2)$ cost of `for (i in ...) x[i] <- ...`.

**Native kernels** (§10) write only to scratch or output storage they allocated. Rill publishes the result after the kernel returns successfully. A Stop inside a kernel unwinds through `sagebrush_interrupt` and leaves session-visible storage untouched.

**Ownership** follows R's "named" rule, in its simple sticky form:
- **Unshared:** a value is unshared only when it is fresh from a computation or a staging copy and bound to exactly one name.
- **Shared (permanently):** a value becomes shared, and stays shared until a copy is made, when it is:
  - bound to a second name;
  - passed as an argument (promise values);
  - stored in a list element, attribute, environment or data-frame column;
  - captured by a closure's environment;
  - returned from a function.
- Every transition is in one module (`values.py`), so it can be audited.

**Pins:**
- Stop midway through a multi-index replacement on a large vector;
- an aliased replacement (`y <- x; y[1:n] <- 0`);
- a replacement inside a function on an argument;
- a native-kernel operation.

Each pin checks that the original values are unchanged byte for byte and that the session still answers.

### 8.4 Recursion: the host stack must be protected by construction

A depth counter alone can't protect a recursive host evaluator: Python's recursion limit or the browser's JavaScript stack could fail first. Rill's evaluator therefore **does not recurse on the host stack for R calls**.

- **The explicit stack.** Closure application, promise forcing, and control flow (`{`, `if`, loops, `switch`, `&&`/`||`) run on an explicit continuation stack, as a trampoline. Deep R recursion grows a Python list, not the host stack.
- **Builtins that call back into R** (`sapply`, `lapply`, `Reduce`, `do.call`, `tryCatch`'s expression, `eval`, S3 dispatch from an internal generic) re-enter the trampoline. Each re-entry is a host segment, with a measured, fixed number of host frames per segment. Most builtins now force their arguments on the explicit stack too (`eval.Callback`). For the few that still nest (`aggregate`, `outer`, `with`, `subset`, `attach`, `curve`, `x[i] <- v` of a promise), the host's own limit is the bound, not a constant: a nested evaluation starts only with room to end it, and otherwise R's "evaluation nested too deeply" is raised, which R code can catch.
- **What counts as depth.** Each closure application and each `eval`/promise-forcing level increments the R depth, compared against `getOption("expressions")`.
  - Valid values are R's documented 25–500000 (`?options`); the default is 5000.
  - Passing the R depth gives R's own message for runaway recursion.
  - Passing `S` first, possible only through deeply nested callbacks, gives R's own message for exhausted stack space, as R does when its C stack runs out.
  - Both texts are recorded from the oracle in A1. A host `RecursionError` or `RangeError` must never reach the user.
- **Pins**, in the CLI and in the browser: direct recursion (`f <- function(n) f(n + 1)`), mutual recursion, recursion through `sapply`, and `options(expressions = 100)`. Each must produce R's message, and the session must still answer afterwards.

### 8.5 Memory: reserve before allocating, in every host

Every allocation or growth site follows one discipline, a real refusal in every host, mapped to R's message afterwards:

1. **Size first.** Lengths, dimension products and byte counts are computed in Python integers, which can't overflow, before anything is allocated. A product past the host's limits (`matrix(0, 2^31, 2^31)`) is refused at that point.
2. **Charge the peak live storage** of the operation: the old value, the new or staging value, masks, index vectors, coercion temporaries and attributes. Per-element costs per storage kind (Python list of floats, NumPy array, strings) are measured per host in A1.
3. **Reserve, then release.** The charge is reserved against the session's allowance before allocating, and released in `finally` when the operation's temporaries die.
   - Where a host can't measure its memory (the browser's JavaScript heap today, as design/matlab.md records), Rill uses fixed, explicit caps instead: per object, per session and per operation's work. They are registered in the limits census and named in the refusal (`_memguard.memory_guard(..., fixed=True)` or `unmeasured=`).
   - One reading of the host's memory serves the small reservations of a loop: for 1 MiB of them together, or 0.05 seconds. Each reservation the check applies to is compared with that reading less what is open and what was given back since; a refusal always rests on a reading just taken, and so does a reservation above 1 MiB and the next one checked after it. A reservation of up to 1 MiB with nothing else open isn't checked, as before (`_rill/mem.py`).
   - Native and Wasm allocations go through the engine's own ledger.
4. **The message.** Refusals raise `SagebrushMemoryError` (lib/_memguard.py's one guard type). Rill maps it to R's own allocation-failure message, recorded from the oracle in A1, keeping Sagebrush's detail (need, allowance) on a following line.

**Pins:** the exact boundary, one past it, a product overflow, and Stop during an allocation, which must release its reservation.

### 8.6 Tests and integration

- `test/rill.test.ts` holds §8.1–§8.5's pins, each run in the CLI, with the Stop and recursion pins also in the browser through the web tests.
- Rill joins the `interrupt-matrix` modes list (scripts/web-tests.mjs, a test-side table, not a workflow file). Its cases cover Stop in a tight `while (TRUE)`, inside `sapply`, inside `tryCatch` (not caught), during `on.exit`, and in a long `lm`. Each is followed by a check that the session answers and keeps its variables.

## 9. Files, network and processes (the correctness review)

Rill reaches files only through Sagebrush's Python file layer, so the existing per-document switches apply unchanged (design/capabilities.md, and William's two permissions, files and network, Nov 2):

**Files.**
- These all use Python's `open`/`os`, so the page's read gate and write gate decide. No Rill module touches the page or the workspace any other way:
  - reads: `read.csv`, `read.table`, `readLines`, `scan`, `file.exists`, `list.files`, `readRDS`;
  - writes: `write.csv`, `writeLines`, `cat(file =)`, `sink`, `saveRDS`, `file.remove`, `file.rename`, `dir.create`, `png()`/`svg()`/`pdf()` devices.
- Every notebook starts with file changes off, including the person's own (#822). Rill's first write raises the page's "wants to change your files" bar exactly as Python's does. Until the person allows changes, the R call fails with R's own write error.
- `write.table`, `write.csv` and `write.csv2` write through the same connection layer as `cat(file =)`, and open, empty and fill the file where R does:
  - Everything that can be checked before the file is opened is: `qmethod`, `quote`, the data, `row.names`, `col.names`, `file`, `fileEncoding` and `append`. An error in one of them leaves the file as it was.
  - Then the file is opened, so an error in `sep` or `eol` leaves it empty, and one in `na` or `dec` leaves the header alone, as in R.
  - The rows are built in full before they are written, so they are never written in part.
  - A size Rill refuses is refused before the file is opened where `sep`, `eol` and `na` are known without running anything (a constant or a variable), and otherwise where they are read.
  - One difference is kept: Rill writes the header at once, while R may still hold it in the connection's buffer when `na` or `dec` is evaluated. Only an argument that reads the same file sees that; the file is the same afterwards.
- `file.rename` is a true rename through workspace ops, as Python's is.
- `setwd` is limited to the document's workspace.

**Network: off.**
- `url()`, `download.file`, `read.csv("https://…")` and `source("https://…")` fail with a Rill message saying the network is off for documents. Its exact text is quoted in the phase PR for the COPY check.
- `install.packages` explains what's built in.
- Nothing in Rill opens a network connection. When the network permission gains a first feature, these route through it.

**Processes.**
- `system()` and `system2()` will route through just-bash, the same shell as Python's `os.system` and `!cmd`, under the same Files and Network permissions (William, Nov 7: "Route through just-bash, like Python"). They stay refused until the PR that wires them, which gets its own SEC review. `shell()` (a Windows function in R) stays refused.
- `Sys.setenv` affects only the session.

**Output.**
- HTML and Markdown from Rill (Rmd preview, `knitr::kable`-like tables) go through `safeHtml`/`renderMarkdown` with `remote: false`.
- Plots are our own SVG.
- Rill must offer no API that emits script or reaches JavaScript.

**RILL-SEC-1: retained connections hold no lasting authority.**
- Opening a file connection (`file()`, `gzfile()`), starting a `sink()`, or selecting a graphics device (`png()`, `svg()`, `pdf()`) grants nothing that lasts.
- Every actual mutation goes through the existing file layer with the document's **current** permission and identity checks:
  - creating or truncating the file;
  - each buffered flush;
  - `close()`;
  - `sink()` output;
  - `dev.off()`'s final write;
  - writes done by `on.exit` cleanup.
- If changes are revoked, or the destination is moved, replaced or removed, an old connection must not be able to write with stale authority. Its next write fails with R's write error, and the file layer, not the connection, decides.
- Rill keeps no write-capable handle across calls: a connection holds its destination's identity and a buffer, not an open host file descriptor with write rights.
- Each write checks that the destination is still the **same file** (the workspace's file identity, not just its path). Reopening by a stored path is not enough: if the file was replaced, moved or removed, the write is refused.

**RILL-SEC-2: an `.Rmd` source is neither execution nor output authority.**
- Opening or previewing an `.Rmd`, reading its YAML front matter, chunk options or inline expressions **must not run code**. Execution follows the existing document Run policy: nothing runs on open, and running is the person's explicit action.
- Chunk options use a closed grammar of the supported options (§5.7). An option can't select:
  - a foreign engine (`engine = "python"`, `"bash"`, `"sql"`, …);
  - a shell or render hook;
  - a Python evaluator;
  - an external renderer;
  - a network destination.
  Such an option is reported as unsupported, and the chunk does not run.
- `results = "asis"` output, tables, chunk labels and figure captions, inline `` `r …` `` results, and SVG are all treated as document content and go through the same sanitizer and escaping (`safeHtml`/`renderMarkdown` with `remote: false`; labels escaped as text). No option turns that off.

**The R-only evaluator boundary, with negative controls.** `eval(parse(text = s))` must evaluate R inside Rill only. Rill must offer no escape to Python, and must not expose `py_run` or anything like reticulate. R values, environments, attributes and function lookup must never reach Python objects, module globals, imports, or foreign-call entry points:
- `.Call`, `.External`, `.C`, `.Internal`, `.Primitive` lookups by string;
- `get`/`mget`/`exists`, `as.environment`, `sys.function`, `environment()<-`.

Escape-shaped calls that Rill doesn't support fail before any effect. Supported R introspection, for example `environment(sum)` and `attr(x, "__class__")`, must return R's own values (recorded from the oracle in A1), never a host object. A1 ships negative-control pins:
- unsupported entry points give an R error and leave the session unchanged, for example `.Call("x")`, `.External("x")`, `.Internal(f())`, and `get("__import__")` (no such R object);
- legitimate introspection returns only R values, for example `environment(sum)`, `attr(x, "__class__")`, a crafted name in `as.name`, and `ls(environment(f))`.

**The gate inventory** (the correctness review's audit) is generated from the code by a census script, like the arraybuffer census. It lists every Rill route to a file, a process or the host, with an explicit gated or refused decision for each. That includes indirect and deferred routes:
- `source()` and module loading;
- connections;
- sinks and devices;
- `on.exit` and finalizer cleanup;
- output and render hooks (Rmd);
- session environment access (`Sys.getenv`/`Sys.setenv`, `options`).

The census proves only that routes are listed. Behavioural pins prove the checks: the permission and refusal pins (files off and on, revocation mid-connection, network refusal, `system()` refusal, the escape negative controls) ship with the **first** host exposure of Rill (A1's CLI, then A2's notebook and worker), not later.

## 10. Performance

The spike measured, under load:
- homework programs run in about a second;
- a `for` step costs about 55 µs;
- `x[i] <- v` in a loop is $O(n^2)$, because each step copies;
- a uniform draw costs about 17 µs.

The plan, measured in each PR and always within §8's rules:

1. **Single-element in-place updates on unshared vectors** (§8.3's ownership rule). This removes the $O(n^2)$, in A1/A3. Multi-element replacements stage and publish, as §8.3 requires.
2. **Typed vector fast paths.** Long doubles and integers use NumPy arrays with NA masks for arithmetic, comparison, summaries and indexing.
   - The crossover length is chosen by measurement in each implementing PR; no number is frozen here.
   - Fast paths must keep R's coercion, NA handling and attributes exactly; the corpus runs both paths.
   - They obey §8.3 (scratch, then publish) and §8.5 (reserve the arrays and masks).
3. **Native kernels**, per William's principle that performance means Rust kernels per runtime: the Mersenne Twister, `sort`/`order`, `rowsum`/`tabulate`-class loops, and the QR.
   - Each is added only where measurements show the need.
   - Each reserves its scratch through the engine ledger, writes only to its own output, is interruptible (§8), and is published by Rill after success.

## 11. Integration checklist (each item a reviewed PR in phase A2)

- **Mode registry refactor (§5.1):** no behaviour change, its own PR.
- **The Rill row:**
  - CLI flag and extensions;
  - kernel `--mode rill`;
  - notebook and board worker flag;
  - `web/notebook/types.ts`;
  - the analyze worker (`src/dataflow.ts` gets Rill's def/use analysis, so reactive notebooks know which cells read which names);
  - `web/code/langs.ts` and `tokens.ts` highlighting;
  - the docsearch index `docs-index-rill.json`, our own one-line summaries plus examples run and compared like MATLAB's `doc_examples`;
  - completion;
  - examples.
- **A host test for each integration item:** the notebook, the Jupyter kernel, the board and the web worker each run at least one corpus case through that host, not only through the CLI.
- **Lazy groups and budgets (§6).**
- **Docs:** README's mode list, `llms.txt`, and capabilities.md's gate inventory.

## 12. Open questions

1. **Oracle packages: approved by the coordinator (Nov 7).** When phases B–D start, `r-knitr`, `r-rmarkdown`, `r-ggplot2`, `r-dplyr` and `r-tibble` go into VM4 `~/sbm-r` only (micromamba, home only, as R itself). They stay black boxes: their source is never read or printed. Before installing, run the VM checklist (no QUARANTINE marker, `lsof -w`, `df` on the exact path). Their versions are recorded in `rill-tests/` provenance.
2. **`system()`: answered by William (Nov 7, ~12:46 PM PST): "Route through just-bash, like Python".** R's `system()`/`system2()` use the same just-bash shell as Python's `os.system` and `!cmd`, under the same Files and Network permissions. They stay refused until the PR that wires them (after A3's builtins), which gets SEC review.
3. **Rmd output formats: answered by William (Nov 7, ~12:46 PM PST).** After HTML, the next output is "PDF (via our LaTeX)": phase B renders HTML, then PDF through Sagebrush's LaTeX pipeline. Slides come later.
4. **Order of A2 and A3 (lanes).** A2 (in the product) comes before the bulk of builtins, so teachers can try Rill early. The conditions given in the design verdicts are folded in:
   - The hardening review: A1 already sets the final routing and budget names, and A2 keeps a minimal, measured first-cell start;
   - The hardening review: A1's corpus and §8's invariants are green, the registry lands alone first, and no eager Rill import or unmeasured core cost is added;
   - The correctness review: the registry refactor stays a separate review, and the host permission pins ship with the first exposed host.
   - The test review: each A2 integration item carries its own host test (§11).

## 13. Estimate

From the spike report, refined by this design:

| Phases | Estimate |
|---|---|
| A (MVP base R in every host) | 14–18 agent-weeks |
| B (`.Rmd` and `\rill` in LaTeX) | 2–3 agent-weeks |
| C (ggplot2) | 3–4 agent-weeks |
| D (dplyr with tibble printing) | 3–4 agent-weeks |

Each phase ends with its held-out score reported, and with no known corpus difference left unexplained in `KNOWN.json`.

## 14. Documented deviations from R

R 4.5.3 in the corpus oracle (C.UTF-8, glibc 2.43, ICU 78.3) is the single source of truth: Rill matches what it prints, including results that look odd but are deterministic (for example `pexp(0.5, rate = -Inf)` is `-Inf`). The exception is where R's own numeric result is inexact or wrong. There Rill gives the right one (correctly rounded for the conversions below), and the corpus records the difference as a `KNOWN.json` row of class `r-inexact`, with the witness in its reason. A zero quantile of `qbinom()` or `qpois()` is `+0` in Rill for every probability, while R gives `-0` for some; `print()` gives `0` for both, `1 / x` or `sprintf("%g", x)` tells them apart (class `zero-sign`). That holds for a size in [-1/2, 0) too, which counts as 0. Two more are deliberate, for files (§9): `cat(..., file = "x")` replaces the file only once its output is ready, so its arguments failing loses nothing, and a connection writes each call's output at once, never holding it until `close()`.

| Area | Example | R 4.5.3 | Rill |
|---|---|---|---|
| Decimal literals and `as.numeric` | `2.374371854141803e175 == 0x1.7fffffffffffep582` | `TRUE` (parsed to a neighbouring double) | `FALSE` (correctly rounded) |
| Hexadecimal constants and `as.numeric` of them (IEEE 754-2019, 5.12.3) | `c(0x1p-1074, 0x10000000000000801)` | `0` and `2^64` | the double nearest each: `4.940656e-324`, `2^64 + 4096` |
| `format(x, scientific = p)` with a penalty near the largest integer: fixed when no wider than the scientific text plus `p` (`?options`, scipen), in whole numbers | `format(1, scientific = 2147483643L)` | `"1e+00"` | `"1"` |
| `%%` of doubles: `x - y * floor(x / y)` exactly, rounded once | `-853.7 %% 0.1`; `1e17 %% 0.7`; `1e300 %% 7`; `1e308 %% 1e-10`; `1 / (-0 %% 1e300)` | `1.887379e-15`; `0.146875`; `0`; `NaN`; `-Inf` | `1.915135e-15`; `0.1441316`; `1`; `8.242448e-11`; `Inf` |
| `%/%` of doubles: `floor(x / y)` of the exact quotient, rounded once | `641.421 %/% 0.171`, and `641.421 %% 0.171` | `3751`, and `0` | `3750`, and `0.171`: `641.421 / 0.171` is just under 3751 |
| The names of a hashed environment, unsorted (`names`, `as.list`, `eapply`, `ls(sorted = FALSE)`): R calls their order arbitrary, so a program that prints them may show another one (section 5.9) | `e <- new.env(); e$b <- 2; e$a <- 1; names(as.list(e))` | `"a" "b"` | `"b" "a"` (as they were made) |
| `as.character` at 15 significant digits | `as.character(8.0383074817840944e-11)` | `"8.0383074817841e-11"` | `"8.03830748178409e-11"` |
| Binomial and Poisson tails at a quantile's jump (with the binom and pois functions, #2630) | `qbinom(2e-15, 2, 1e-15, lower.tail = FALSE)` | `1` | `0` |
| `qbinom` where a tail is exactly halfway between two doubles | `qbinom(0.641, 1, 0.35900000000000115)` | `1` | `0` |
| `qbinom` and `qpois` for `p` near $2^{-1074}$ | `qbinom(2^-1074, 215, 2^-5, lower.tail = FALSE)` | `215` | `214` |
| `qbinom` and `qpois` of a log probability whose limit is the leading term of a tail (`quant/test_3.R`: `quant-18` to `quant-20`, `quant-26`) | `qbinom(-0x1.7fffffffffffep-199, 3, 0x1.0000000000001p-200, log.p = TRUE)` | `0` | `1` (exact, after the allowance) |
| `qbinom` and `qpois` of a log probability near the largest double (`quant-21`, `quant-22`) | `x <- 1.7976931348623157e308; qpois(-x, x, log.p = TRUE)`; `qbinom(-x, x, 0.5, log.p = TRUE)` | `Inf`; `NaN` | `0`; `0` |
| The sign of a zero quantile of `qbinom` and `qpois` | `1 / qbinom(0.5, 1, 0.125)` | `-Inf` (`-0` for some probabilities) | `Inf` (`+0`) |
| `median` of an even count, `mad` and `mean(trim = 0.5)`: the mean of the two middle values | `sprintf("%.17g", median(c(1.0713672570735397e-14, 0.753907684333335)))` | `"0.37695384216667283"` (about 1 random pair in 10,000 is off in the last place) | `"0.37695384216667288"` (the nearest double) |
| `dnorm`: the last digits, and where the density becomes 0 (`rill-tests/distributions/test_9.R`: `d9-dnorm-scaled` for an `sd` other than 1, `d9-dnorm-near-mean`, `d9-dnorm-end`) | `sprintf("%.17g", dnorm(25.1, 4.3, 2.3))`; `sprintf("%.17g", dnorm(1.6))`; `dnorm(38.59e-200, 0, 1e-200)` | `"3.0192835958753894e-19"`; `"0.11092083467945554"`; `0` | `"3.0192835958753812e-19"`; `"0.11092083467945557"`; `1.689752e-124` |
| `dexp`, `pexp`, `qexp`: the product with `rate`, and rates below $2^{-1024}$ | `sprintf("%.17g", dexp(700, 0.3))`; `pexp(1e308, 1e-310)` | `"1.8848641533718388e-92"`; `0` | `"1.8848641533718534e-92"`; `0.009950166` |
| `qexp`, `qunif`, `dexp` where $e^p$ or $e^{-\mathrm{rate} \cdot x}$ alone is below $2^{-1022}$ (`test_14.R`) | `qexp(-800, 0, log.p = TRUE)`; `qexp(-800, 1e-310, log.p = TRUE)`; `qunif(-800, 0, 1e308, log.p = TRUE)`; `dexp(7.6e-298, 1e300)` | `NaN`; `NaN`; `0`; `0` | `Inf`; `3.667875e-38`; `3.667875e-40`; `8.633636e-31` |
| `pexp`, the log of the lower tail where $\mathrm{rate} \cdot x$ is below $2^{-1022}$ (`test_40.R`: `d40-pexp-tiny`) | `pexp(1e-200, 1e-200, log.p = TRUE)`; `pexp(3e-162, 3e-162, log.p = TRUE)` | `-Inf`; `-743.7469` | `-921.034`; `-743.8403` |
| `dexp` with the smallest rates, and its log near $\mathrm{rate} \cdot x = \log(\mathrm{rate})$ | `dexp(1, 5e-324)`; `sprintf("%.17g", dexp(0.14531800680373108, 1.1885380511944255, log = TRUE))` | `0`; `"8.0428457674142084e-06"` | `4.940656e-324`; `"8.0428457673639302e-06"` |
| `qunif` at and next to an end, and on an interval wider than the doubles (`test_11.R`: `d11-qunif-lower-end`, `d11-qunif-near-zero`, `d11-qunif-wide`) | `qunif(1, 0.2, 0.9) == 0.9`; `qunif(1e-20, -1, 0, lower.tail = FALSE)`; `qunif(0.5, -1e308, 1e308)` | `FALSE`; `0`; `Inf` | `TRUE`; `-1e-20`; `0` |
| `qnorm`, `pnorm`, `punif`, `dunif` where `sd` times the standard quantile, `q - mean` or `max - min` alone is past the largest double (`test_40.R`) | `qnorm(1e-5, 1e308, 4.593045035329905e307)`; `pnorm(1.5e308, -1.5e308, 1e308)`; `punif(0, -1e308, 1e308)`; `dunif(0, -1e308, 1e308)` | `-Inf`; `1`; `0`; `0` | `-9.588835e+307`; `0.9986501`; `0.5`; `5e-309` |
| `pnorm` between half the smallest double and that double | `pnorm(-38.48)` | `0` | `4.940656e-324` (the nearest double) |
| `pnorm` in the last digits: up to 5 units in the last place from R | `sprintf("%.17g", pnorm(-2.790989601076314))` | `"0.002627358025099071"` | `"0.0026273580250990728"` (exact here; largest error found in Rill: 3.8 units) |
| `qnorm` of probabilities below `exp(-729)`: up to 2 units from R | `sprintf("%.17g", qnorm(-3.100935266679676e+125, log.p = TRUE))` | `"-7.8751955743075704e+62"` | `"-7.8751955743075686e+62"` (exact here; largest error found in Rill: 0.71 units) |
| The last places of `qnorm` of a log probability | `sprintf("%.17g", qnorm(-443.52, log.p = TRUE))` | `"-29.638180203292194"` (5 units in the last place off) | `"-29.63818020329221"` (within 4 units, the largest error seen being 2.51; here the nearest double) |
| `qnorm` of a log probability next to log(1/2), where the quantile is near 0 (`quant/test_3.R`; with an infinite `sd`, `quant-28`, it is `Inf` where R has `NaN`) | `sprintf("%.17g", qnorm(-0.6931, log.p = TRUE))`; `qnorm(log(0.5), log.p = TRUE)` | `"5.9133457784280709e-05"`; `0` | `"5.9133457784173251e-05"` (the nearest double); `2.906494e-17` (exact for the double `log(0.5)`, which is not quite log(1/2)) |
| The log of an F density next to 1 | `df(1e-20, 2, 10, log = TRUE)` | `-1e-20` | `-1.2e-20` (exact) |
| `pt`, `pf`, `dt`, `df` in the last digits | `sprintf("%.17g", pf(40, 3, 28, lower.tail = FALSE))` | `"2.9595879507409857e-10"` | `"2.9595879507409888e-10"` (the nearest double) |
| `gamma`, and `choose` with `k >= 30` (plan80 family 2) | `sprintf("%.17g", gamma(30))` | `"8.8417619937397008e+30"` (1 ulp off 29!) | `"8.8417619937397019e+30"` (correctly rounded) |
| `mean()` of doubles and complex numbers, and the mean in `summary()` | `print(mean(c(1e19, 1, -1e19)), digits = 17)` | `0.66666666666666663` | `0.33333333333333331` (exact: 1/3) |
| `formatC` with the `0` flag and a negative width (#22297) | `formatC(5, width = -8, flag = "0")` | `"50000000"` | `"5       "` (spaces) |
| `perl = TRUE` patterns on which R's engine reaches its match limit | `grepl("(\\w+\\s?)+$", paste0(strrep("word ", 40), "! ab"), perl = TRUE)` | `FALSE`, with the warning `match limit exceeded` | `TRUE` (the match is there) |
| `merge()`: rows with the same key, and rows without a match (#23097) | `merge(data.frame(k = rep(1:3, 3), v = 1:9), data.frame(k = 1:3, w = 4:6))$v` | `1 7 4 2 5 8 6 3 9` | `1 4 7 2 5 8 3 6 9` (they keep their order) |
| `cor`, `cov`, `var` and `sd`: large means, very small and large values, last digits | `cor(1e16 + c(0, 2, 2), 1:3)`; `x <- c(1e-200, 2e-200); cor(x, x)`; `y <- c(1e200, 3e200); sd(y); sd(y) == sqrt(var(y))` (exact values: 0.8660254..., the root of 3/4, 1, and the root of 2e400) | `0.7071068`; `NaN`; `Inf`, `TRUE` | `0.8660254`; `1`; `1.414214e+200`, `FALSE` (the doubles nearest to the exact values) |
| `cat()` to a file its own arguments read, or whose arguments fail (R-80 #9) | `writeLines("keep", "x"); try(cat("a", stop("no"), file = "x")); readLines("x")` | `character(0)` (emptied before the arguments run) | `"keep"` |
| `cat()` and `writeLines()` to a path that can't be opened (R-80 #9): the error comes when the output is ready, after all arguments ran | `tryCatch(writeLines("a", "/no/dir/x", sep = {cat("S"); "\n"}), error = function(e) 0)` | prints nothing, `0` | prints `S`, `0` |
| A connection's output seen before it is closed (R-80 #9) | `f <- file("x", "w"); writeLines("a", f); readLines("x")` | `character(0)` (still in R's buffer) | `"a"` |
| `write.table()` and its relatives, a refusal for lack of memory where `sep`, `na` or `eol` is an expression still to be computed (#23373): it can come after the file was opened, as an error in that expression does in R too. With a constant or a variable there, the refusal comes before | `writeLines("old", "x"); write.table(d, "x", eol = strrep("\n", 1000))`, with more text in `d` than there is room for | writes the table | refused; `x` then holds the header line alone |
| `lm()`: numbers that are 0 in exact arithmetic (coefficients, residuals, effects), a coefficient whose digits end in a 5 at the last one shown (R's can lie a last bit beside the exact number and print another digit), and what depends on them: `$qr$qr` and `$qr$qraux` of a column that was moved because next to nothing was left of it | `y <- c(1, 3, 2, 5, 4); x <- rep(0, 5); lm(y ~ x)$residuals[2]` | `2.220446e-16`, `1.180569e-16` or `0`, by processor | `0`; in general another number of this size, often 0 |
| `lm()`: the sign of a row of `$qr$qr`, and of the effect that belongs to it, where the element that decides it is 0 in exact arithmetic (centred `x` whose first two values are its mean, dummy variables, polynomials); the later effects, those of the residuals too, and what is below the diagonal then differ as well. Each program takes the sign of its own rounding error. Coefficients, fitted values, residuals and rank agree up to rounding | `x <- c(7, 7, 7, 6, 8); y <- 1:5; lm(y ~ x)$effects[2]` | `-0.7071068` | `0.7071068` |
| `lm()`: a column of which nearly exactly `1e-07` is left (within the rounding error of what is left: about `1e-9` of that limit, more after a column that was itself nearly dependent) | `$rank`, `$qr$pivot` | either side, by processor | either side |
| `lm()`: a coefficient too small for an ordinary double (0, or one of the few numbers below about `1e-308`), used in the others | `x <- c(1, 2, 4) * 1e200; y <- c(1, 2, 3) * 1e-200; lm(y ~ x)` | intercept `2e-200` (with a slope of 0) | `5e-201` (with the slope of 6.4e-401, as in exact arithmetic) |
| `lm()`: a coefficient past the largest double beside others | `x <- c(1, 2, 4) * 1e-200; y <- 1:3 * 1e200; lm(y ~ x)$coefficients` | `-Inf Inf`: the others are computed from the `Inf` (the first is about `5e+199`) | refused in words |
| `lm()`: a column whose norm is no ordinary double: below about `1e-308`, or above the largest double | `x <- c(1e-310, 1e-310); y <- x; lm(y ~ 0 + x)$coefficients`; `x <- c(1.5e308, 1.5e308); y <- c(1, 2); lm(y ~ 0 + x)$coefficients` | `NaN`; `0` | `1`, the exact answer; refused in words |
| `summary()` of an `lm()` fit whose response's squares overflow: R squared, adjusted R squared and F (`perfect-both-infinite` and `perfect-spread-overflow`, `-origin`, `-rough` in `rill-tests/lm/test_5.R`) | `x <- 1:6; y <- 1e200 * c(1, 3, 2, 5, 4, 6); s <- summary(lm(y ~ x)); s$fstatistic[[1]]` | `NaN` (R squared too); for a response near 1e153 to 1e155 it can also be a finite wrong 0, or `Inf` for F | `14.56061` (14.560606... in exact arithmetic): the three numbers are the doubles nearest their exact values for the fitted values and residuals, in whole-number arithmetic (`_explained` in `lib/_rill/lm.py`). The residual standard error is `Inf` in both. Of an exact line the residuals are rounding noise, and F is then a large number that means only that |
| `summary()` of an `lm()` fit whose response's squares are too small for a double: the same three numbers | `x <- 1:4; y <- c(3, 1, 4, 1) * 1e-200; s <- summary(lm(y ~ x)); c(s$r.squared, s$adj.r.squared, s$fstatistic[[1]])` | `NaN NaN NaN` | `0.06666667 -0.4 0.14285714`, as in exact arithmetic (`_explained`) |
| `summary()` of an `lm()` fit with a constant response: R squared, adjusted R squared and F (`explained-constant-response` in `rill-tests/lm/test_10.R`) | `x <- c(1, 2, 3, 4, 6); y <- rep(1, 5); summary(lm(y ~ x))$adj.r.squared` | a number from the rounding of the residuals, such as `0.3167399` | `NaN`: the residuals and the spread of the response are exactly 0 here, so each is 0 / 0. Where rounding leaves residuals that aren't 0, Rill's numbers are noise too |
| `weighted.mean()`: the last bits, products too small for a double, and products or weights that cancel or nearly do: Rill rounds the exact mean once (`lib/_rill/weighted.py`) | `weighted.mean(c(0.1, 0.2, 0.3), c(1, 1, 1)) == 0.2`; `weighted.mean(1e-200, 1e-200)`; `weighted.mean(c(1, 5, 1), c(1, 1e-30, -1))`; `weighted.mean(c(1e20, 1, -1e20))` | `FALSE`; `0`; `NaN`; `0` | `TRUE`; `1e-200`; `5`; `0.3333333` |
| `round()`, and `printCoefmat()` which rounds with it, to more than 22 decimals, or to `digits` below -22: the result is the double nearest the decimal, ties to the even digit; R's can be some last bits beside it, and its ties go either way | `round(3.5e40, -40) == 4e40`; `round(2.7776317e-33, 44) == 2.7776317e-33` | `FALSE`; `FALSE` | `TRUE`; `TRUE` |
| Complex powers through the logarithm, last digits (`^` past whole exponents of 65536) | `print(complex(real = 1.9900083305560516, imaginary = 0.1996668332936563)^1i, digits = 17)` | `0.69603614136299474+0.57815607148459069i` | `0.69603614136299474+0.57815607148459058i` |
| `summary()` of a data frame with a column whose summary has numbers below 1e-11 or from 1e34 up: shown where the text is the same for every number within 7e-15 of the nearest 12-digit decimal (R's lay within 1e-15 of it in 1500 recorded frames), refused otherwise: most such frames at `digits = 13` and above, and ties of the digits shown; and `format(, digits = NULL)` of such a summary of a vector, by the same rule | `summary(data.frame(x = 4.994414925355e+40), digits = 12)`; with `options(digits = 10)`: `format(summary(5.605097631549999999e-120), digits = NULL)` | `4.99441492536e+40`; `5.605097632e-120` | refused |
| `summary(digits =)` from 16 on: the last bits, as in `signif()` | `sprintf("%.17g", signif(96369649.540000007, 22))`; the case `sum-default-digits-last-bits` in `rill-tests/stats` | `96369649.540000021` | `96369649.540000007` |
| `summary(digits =)` at 14 and 15 digits: the last bit of some numbers | `sprintf("%.17g", summary(9.973617372684512e-09, digits = 15)[["Mean"]])` | `9.9736173726845103e-09` | `9.9736173726845086e-09` |
| `summary()` of a linear model with `correlation = TRUE`: the last bits of the correlations, whose diagonal is exactly 1 in Rill | the case `cx1-lm-correlation-last-bits` in `rill-tests/stats` | `0.99999999999999978` on the diagonal | `1` |
| `summary()` of a linear model with `correlation = TRUE`, a fit that is perfect on paper: whether R has correlations depends on whether its residuals are 0 or about 1e-16, by accident of rounding. Rill gives them, but for a response that is all 0, as R | `y <- c(3, 3, 3, 3); x <- c(1, 2, 3, 5); summary(lm(y ~ x), correlation = TRUE)$correlation`; the case `s2-lm-correlation-constant-response` in `rill-tests/stats` | `NaN` | `1`, `-0.8807048` |
| `summary()` of a linear model with `correlation = TRUE`, predictors or a response so small or large that the variances keep fewer than 35 bits, or a correlation that is 0 but for rounding where a variance is past the numbers' range: refused, as R's value goes by the last bits | the cases `r8-lm-scales-few-bits`, `-few-bits-response`, `-centred`, `-both-ends` in `rill-tests/stats` | `-0.9049366` for -0.904534; `NaN` for 0 | refused |
| `summary()` where R runs the program's own methods: of `mean()`, `quantile()`, `sort()` for the numbers' type; of `length()`, `levels()`, `is.na()`, `as.integer()` for a factor or a logical vector; of `length()` and `names()` for a frame's columns and their summaries; of `dim()`, `dimnames()`, `is.na()`, `unique()`, `seq()`, `c()`, `[` and others for the kinds of value they were seen to run for; in `lm()` and printing a linear model's summary; and in `print()`, `format()` and `rev()` of a summary, of `names()`, `dim()`, `is.na()`, `is.numeric()`, `is.finite()`, `[`, `[<-` and others | `length.factor <- function(x) stop("called"); summary(factor(1:3))`; the cases `r8-own-...`, `r9-own-...`, `r10-own-...`, `r11-own-...` and `r12-own-...` in `rill-tests/stats` | calls them | refused in words |
| `rev(summary(x))`, a table without a dim: `str()`, `summary()`, `data.frame()`, `split()`, `tapply()`, `rowsum()`, `weighted.mean()`, `noquote()`, `anyDuplicated()`, `aperm()`, `gsub()`, `dim<-` and `attributes<-` of it | the cases `r9-rev-str`, `r9-rev-split` in `rill-tests/stats` | the results a table gives | refused in words |
| `format()` of a reversed summary in a program that has a `.default` or `.table` method of its own for one of some 30 functions (`c`, `unique`, `range` and others), and `print()` of one beside its own `print.matrix`: R passes most of them over | `c.table <- function(...) 1; format(rev(summary(c(1, 2, 4))))` | `"4.000000"` first | refused |
| `summary(maxsum =)` beyond 1e10 and below 2^52, where the levels don't fit it: R asks for a vector of that length | `summary(factor(1:3), maxsum = "1e13")` | an error of its memory | refused |
| `summary(digits =)` of a Date from 16 on: a whole day can change, where the last bit lies on the other side of midnight | `summary(as.Date(-2667), digits = 22)` | `"1962-09-12"` | `"1962-09-13"`, the date itself |
| `summary(digits =)` at 1 to 15 digits, and `format(, digits = NULL)` of such a summary, of a very small or large number, whose rounding takes a power of ten above 10^22 (12 digits: below 1e-11 or from 1e34 on; 1 digit: below 1e-22 or from 1e23 on), a number that is a decimal tie or next to one (at 15 digits up to 0.3 of the last digit from it): the last digit kept | `summary(c(1e-300, 1e300), digits = 1)[["3rd Qu."]]`; `summary(9.3605e117, digits = 8)` | `7e+299`; prints `9.361e+117` | `8e+299`; prints `9.36e+117` |
| `summary()` of numbers all below 2.2e-308 in size, printed or formatted, beside a decimal tie: the last digit shown (12 of 135 random programs with such a tie). At larger numbers whose rounding takes more than 22 decimals such a tie is refused | `summary(c(3.43e-311, 4e-310), digits = 5)`, the median | `2.171e-310` | `2.172e-310` |

In the `%%` and `%/%` rows a large quotient is the usual cause of a difference. Of 100,000 random pairs `k * y` and `y`, `y` with three decimals up to 9.999, none differed at 7 digits for `k` up to 2048. Of 100,000 with `k` from 2049 to 20,000, 23 pairs had a `%/%` that differs by one (and so another `%%`), and in about a quarter `%%`, nearly 0 or nearly `y`, showed other digits. For whole numbers up to 2^53 in random pairs none differed; larger ones can. With tiny quotients two things differ: a negative `x` too small to show beside `y` gives `y` itself, the exact remainder rounded (`-1e-20 %% 1` is 1, and 0 in R), and a remainder of zero by a finite `y` is never `-0` (R has it for `-0 %% 1e300`). The warning "probable complete loss of accuracy in modulus" comes where R's does, though Rill's remainder is the exact one.

In the binomial and Poisson row, R's tail probability at the jump is 15 ulps above a high-precision (200-bit) reference value (`0x1.203af9ee75622p-49` against `...613`), and that is enough for its quantile search to land one step away; the other named cases are 143 ulps off (R's `ppois` at a mean of 1e-300). No published source we found gives those values, so they aren't reproduced. Rill's binomial and Poisson tails are within an ulp or two of the reference, so a quantile exactly at a jump may differ from R's by one step.

A quantile compares `p`, less its allowance, with the exact tail rounded once to a double (twice for `qbinom` above 3/4, as measured in R). A tail that is exactly halfway between two doubles goes to the even one. R does the same wherever its own `pbinom()` gives that double (15,026 of 24,000 such calls with sizes 1 to 6 and `p` below 3/4). At the others R's tail is an ulp or so off, and its answer can be one step from Rill's; in all, Rill gives R's answer at 17,315 of the 24,000. Next to $2^{-1074}$, the smallest double, R's binomial tails can be a whole multiple of it off: `pbinom(1, 2, sqrt(1.3) * 2^-537, lower.tail = FALSE)` is 2 of them in R and exactly 1.3, so 1 in Rill. There a quantile can differ by a step too.

For a probability very close to 1, a quantile follows R's doubles, which resolve the tail only to multiples of $2^{-53}$, and so can be off the exact smallest $x$: `qbinom(1 - 2^-53, 1000, 0.5)` is 624 in both, exactly 629. The difference shrinks as $1 - p$ grows (it is gone by 64 units of $2^{-53}$ at size 1000, by about $2^{15}$ units at size $10^6$) and grows with the size (175 for the same `p` at size $10^6$). The other tail, `qbinom(2^-53, 1000, 0.5, lower.tail = FALSE)`, gives the exact one.

The counts and errors in the next four paragraphs are of 20,000 random points each, from `rill-tests/sample-dist.py` (Python's `random.Random` seeded with `52494C4C:` and the sample's name, which stands in brackets; the ranges are in the script). With `--r` it compares with R too. The errors are the largest found, not bounds.

In the `dnorm` row, Rill takes $z = (x - \mu)/\sigma$ and its square in two doubles each (Goldberg 1991, Theorem 6 and the formula for an exact sum at the end of its proof), since an error of $z$ counts $z^2$ times in $e^{-z^2/2}$. For `sd = 1` the density was up to 2.5 ulps off for $|x| < 5$ and 2.5 beyond, R's 9.1 and 3.2; 10487 and 12821 of the 20,000 doubles are the same [dnorm-near, dnorm-far]. For other means and `sd`s it was up to 2.8 ulps off, R's 1894 (a relative 4e-13, far out), and 1048 are the same [dnorm-scaled]. Rill's density is 0 only where the exact one rounds to 0. R's is 0 from about $z = 38.57$ on whatever `sd`, and has only a few digits just before; Rill was up to 3.4 ulps off there with a small `sd` [dnorm-small-sd]. For an `sd` below about 2.2e-309 R gives `Inf` for a finite density, and where $x - \mu$ passes the doubles and $z$ doesn't, 0. The log density was R's double at all points with `sd = 1` [dnorm-log, dnorm-log-mean], and at 13425 with others [dnorm-log-scaled].

In the row of the exponential distribution, Rill multiplies `rate` and `x` exactly, in two doubles. For rates from 1e-3 to 1e3 and $\mathrm{rate} \cdot x$ up to 650, its density, its upper tail and the log of its lower tail were up to 1.9, 1.0 and 2.3 ulps off, R's 863, 849 and 824; 10892, 14337 and 13864 of the 20,000 doubles are the same [dexp, pexp-upper, pexp-lower-log], and between 14711 and 16655 of the other probabilities and quantiles [pexp-lower, pexp-upper-log, the four of qexp]. Past $\mathrm{rate} \cdot x = 708$, and for logs $p$ below -708, the exponential alone has fewer digits or is 0. Rill takes $e^{-512}$ out of it, so a large or a small rate brings the result back: up to 3.6 ulps off at 90,000 random points of `dexp`, `qexp` and `qunif`. R treats a rate below $2^{-1024}$ like 0. The log density at `x = 0`, `rate = 1` is 0 in both, but -0 in R.

In the `qunif` row, Rill measures the share from the end where it is at most 1/2, $1 - p$ being exact there. So `p = 0` and `p = 1` give the ends themselves, and no result lies outside them; R's lower tail, `min + p * (max - min)`, misses `max` at `p = 1` for some ends, on either side, and its upper tail misses it at `p = 0`. For ends with two decimals and `p` with three, results were up to 1.0 ulp of the larger end off, R's 1.9 and 2.8; 17037 of the 20,000 doubles are the same for the lower tail and 16548 for the upper [qunif-lower, qunif-upper], 13802 and 19125 for a log `p` [qunif-lower-log, qunif-upper-log].

In the `pnorm` row, Rill takes $e^{-x^2/2}$ with $x^2$ in two doubles, times a Taylor series for the rest of the tail (from 16 standard deviations on, DLMF 7.12.1). From 5 to 38.4 standard deviations out, 8019 of the 20,000 doubles are R's and the others up to 5 ulps away; Rill was up to 3.2 ulps off, R 4.9 [pnorm-tail].

In the `gamma` row, R is exact at the integers up to 28 and at 9 above, and Rill's integers are correctly rounded throughout. At non-integers, R's values were up to 2e-13 (relatively) from a 200-bit reference on 2000 sampled points, and Python's within 7e-16, so the two agree to 12 significant digits. For `choose(n, k)` with an integer `n` and `k >= 30`, R's value is up to 3e-11 from the exact binomial coefficient, and Rill rounds the exact one. Below `k = 30`, Rill's `choose` matches R to the last bit.

In the `mean()` row, Rill's mean of doubles is the exact mean of the values, rounded once to a double (ties to even), a complex one by parts; trimmed means and the median of an even number of values the same. No order of adding matters, and a sum past the largest double gives no `Inf`, where R's mean of three copies of the largest double is `Inf`, and of two or four is not. R's last digit is another one in rare cases: in 38 of 16,000 samples of 10 to 100 numbers (`rnorm`, `runif` and two decimals), and in 2 of 1,699 further vectors of 2 to 30,000 numbers (7 of them with `trim = 0.1`). Where large values cancel, the difference shows in ordinary printing. Means of integers and logicals are R's, and so are `colMeans()` and `rowMeans()`.

In the `formatC` row, R pads a left-justified number with zeros on its right, in formats `g`, `f`, `e`, `E`, `G` and `fg` (integers formatted with one of these too), which changes the number (5 becomes 50000000), its exponent (`5.0000e+0000`) or its stated precision (`5.000000`). C's `printf` says that `-` overrides `0`, and R does the same for format `d`, for a flag of `"-0"` and in `sprintf`. Rill pads with spaces throughout.

`solve()`, `det()` and `chol2inv()` run LAPACK's steps, and R's OpenBLAS adds in an order of its own that also depends on the processor. The last digits can differ, and so can an entry that cancels to rounding (`4.44e-16` for `0`). Where only that rounding decides between two answers, Rill refuses: `solve()` of a matrix with more than 64 columns whose reciprocal condition number is within a factor 8 of the default `tol`, and `det()` where one order gives 0 and another overflows. With a `tol` that the user sets far below the default, such as `1e-30`, Rill can solve a matrix that is singular to rounding where R stops, and the other way round.

In the `merge()` row, R's order of rows with the same key, and of rows without a match (`all`, `all.x`, `all.y`), is not documented, and from 9 rows on in a data frame it need not be their own; Rill keeps the order of the first frame's rows, then of the second's. For unmatched rows with different keys this shows with `sort = FALSE`, and with the default sort only among keys that sort alike (NA and NaN). With `sort = FALSE` the matched rows of a repeated key stand together, in R and in Rill; its unmatched rows need not. The rows themselves are the same. With two or more `incomparables`, R 4.5.3 still matches some of them, by their order, which `?merge` and `?match` don't say, and with strings its answer can change from run to run; Rill refuses in words where a key on both sides is one of them, in `merge()` as in `match()`. With `all = TRUE` or `all.y = TRUE`, R leaves out a row of the second frame whose key equals an incomparable value only after its conversion to the first key's type (1 for 1.5 or `TRUE` beside whole numbers); Rill adds it as a row without a match, as `?merge` says.

In the complex power row, $z^w$ is $\exp(w \log z)$, and Rill takes $\log|z|$ for $\frac12 < |z|^2 < 4$ as $\frac12 \log(1 + t)$ with $t = |z|^2 - 1$ exact and then rounded once. R's last digit differs there in up to 1 of 4 logarithms, by 1 or 2 units in the last place. The power multiplies that difference by the size of $w \log z$. Now and then the last digit differs outside that range too. So Rill refuses a power in words where the difference could reach the digits R prints: where a product of a part of $w$ with $\log|z|$ or with the angle of $z$ is over $2^{25}$, unless the result is surely 0 or infinite. `(0.6+0.8i)^1e12` is refused and has a value in R. A base with one part 0 is exempt where its modulus is below $\frac12$ or at least 2, so `2^1e16i` is computed. Whole exponents up to 65536 are multiplied out and equal R's. `exp()` of a complex number whose real part is over 709.78, where $e^x$ alone overflows, is $e^{x/2} \cos y \cdot e^{x/2}$ in Rill, and its last digits can differ from R's. A complex division agrees with R digit for digit, but where the ratio of the divisor's parts is subnormal, the last digit can differ; where a step of it would leave the range of doubles and it shows in the result, Rill refuses.

In the `cor` row, finite doubles are integers times a power of two, and Rill computes $n\sum xy-\sum x\sum y$ and the two like it as exact integers. One division, for `cor` with one square root, then gives the double nearest to the exact value. `sd(x)` is `sqrt(var(x))`, as in R; only where the variance overflows or is below the normal doubles (numbers near 1e200 or 1e-300, say) is it the double nearest to the exact root: there `sd(x) == sqrt(var(x))` is `FALSE` in Rill and `TRUE` in R, whose `sd()` is `Inf` or 0. So `cor(x, x)`, `cor(x, -x)` and `cor(x, 2 * x)` are exactly 1 or -1, no result leaves $[-1, 1]$, and nothing underflows or overflows on the way. R's results were never nearer on 9,342 pairs checked with exact fractions. On ordinary data the two agree to 15 digits or so; where the spread is tiny beside the mean they can differ in the first digits, as in the row. A constant vector is `NA` with R's warning. R 4.5.3 sometimes gives that warning for `cor(m, method = "kendall")` of a matrix with missing values and no constant column, and not at the next run of the same call; Rill doesn't. A call estimated at more than a minute is refused: some 800,000 pairs for Kendall's, some 3,800 columns for a matrix; a million pairs of ordinary numbers take a second or two.

**Condition calls.** An R error or warning names the call it arose in, and inside one of R's own functions that is an expression of the function's code. Rill doesn't carry such expressions (§2): it gives R's message without a call (`Error: '3' is not a function, character or symbol`), no "Calls:" line, and `NULL` for the call in `warnings()[[1]]`. The recorder takes the same calls out of R's headers (`rill-tests/run.py`, `plain_headers`), so the corpus compares the messages. A header stays whole when its call is the program's own: the call as written, token for token, a method R chose for it (`print.foo(x)`, `Summary.factor(…)` with the program's values), a replacement call the evaluator makes from the program's assignment, or `FUN(X[[i]], ...)`, which `?lapply` documents. For `factor` and `formatC` Rill names the user's call, with R's message. After `x <- Map(warning, 1)`, `warnings()[[1]]` is `NULL` in Rill, where R prints a call of its own; the corpus reads `names(warnings())`. Tests that read `conditionMessage()` match exactly. `KNOWN.json` lists the cases that still differ under the class `internal-call`.

**The apply family.** What these functions don't take yet is refused in words where R answers. `outer()`: a function that gives a list, data frame or expression; a list, an array of one or three extents, a matrix beside NULL or an environment without variables as X or Y; an empty extra argument for a builtin; a result of a class with a `dim<-` or `dimnames<-` method of the program's. `apply()`: a list with a class or a dim as X; an array without cells where the function gives a table, a symbol or an expression; expressions as results over several margins. `sapply()` and its like: results that would make a list matrix; `simplify =` of a class other than factor and Date; a factor with an NA level as X; results of a class with a `length()` or `dim()` method of the program's (`mapply()` and `Reduce(accumulate = TRUE)` too). `vapply()`: a matrix, list or factor as `FUN.VALUE`. `Reduce()`: a data frame as `accumulate`, an environment with variables. An empty argument passed on to a builtin (``sapply(x, `[`, , 1)`` and `(function(...) rep(...))(1:2, , 3)` work): to `seq()`, `diag()`, `all.equal()`, `levels()`, `prettyNum()`, `expression()`, `[<-` and `$`; to `[[` with several subscripts; for the function given to `aggregate()`, `sweep()` or `outer()`; as the first argument by position of `sort()`, `head()` or `setdiff()`, or by name beside a value for it; for the `...` of a function with a first argument of its own; and where the program has its own method for that builtin.

**The program's own `print()`, `format()` and `summary()` methods for R's classes and types** (`print.factor`, `print.numeric`, `format.Date`, `summary.default`) are used as R uses them (`rill-tests/s3/test_3.R`): called by the program, its method comes first; at the prompt too, for a value with a class and for functions; from inside R's functions (`lapply(x, print)`, the elements of `print(list(x))`) only where R has none of its own, so never its `.default`. A function of R's doesn't see a method defined in the function that called it, and none is looked for in what is `attach()`ed. `NextMethod()` goes on to R's own where that is the one R would run for the value by itself (`print.ordered` to the factor's), and is refused elsewhere (`format.factor`, whose next is the codes'), as is `NextMethod(x = y)` where R's own method for a class would get `y`, or `y` has a class. A function of R's called inside `with()` doesn't see a method among its data either. Refused, never ignored: a value whose R method calls the program's for what it holds, as a data frame with a numeric column and a `format.numeric()`, or `format()` of a factor with a `format.character()`.

**NaN with NA.** `?NaN` says that whether a computation with both returns `NaN` or `NA` "is not guaranteed and may depend on the R platform". On the oracle an `NA` that arithmetic made wins over an earlier `NaN` in `sum()`, `rowSums()` and their kin, and a literal one doesn't. Rill has one `NA`, and the first of the two decides. `is.na()` is `TRUE` either way.

**Symbols and line widths.** The symbols of `pch` have the shapes and sizes measured in R's `pdf()` output, relative to the text, with two differences of our own: a triangle is 1% wider (it is the renderer's marker, the same in every mode), and wide outlines have sharp corners and ends where R rounds them. A line is one pixel wide for each unit of `lwd`, where R's `svg()` and `pdf()` draw 0.75 points on a page of the same 504 points; `?par` leaves the unit to the device. As in R's `svg()`, a width under 0.01, 0 included, is drawn as 0.01, which on a screen can't be seen. R's `svg()` draws no circle with a radius under 0.5 points (`pch = 1` below a `cex` of about 0.185); Rill's keep shrinking.

**Segments of type "b".** A segment stops half a character's height short of both points, and one shorter than two such gaps is left out, as in R. Where two points are exactly two gaps apart, R's rounding decides: of the 26 equal distances in `plot(seq(0, 80, by = 3), rep(1, 27), type = "b", xlim = c(0, 80))` it draws 13, and 16 with all the numbers ten times larger. Rill draws every one, as a dot. After `par(mfrow =)` or `par(mar =)`, `lines()` and `points()` still draw in the current plot's own region, with its own gap, until the next plot starts; R moves to the new region at once. Outer margins (`par(oma =)`) aren't drawn: the plots take their room, so everything along an axis, the gaps too, is drawn larger there by the same factor, and the segments end at R's coordinates. `legend()` too measures the current plot's region: called after `par(mfrow = c(2, 2))` without a new plot it returned a width of 2.561 where R has 2.371.

**Sizes in a layout.** Symbols and text shrink with `par(mfrow =)`, `par(mfcol =)` and `layout()` as `?par` says, to 0.83 or 0.66 of their size, and `mtext()` doesn't (`?mtext`). R's `pdf()` rounds text to whole points (10 and 8 for 12); Rill draws 9.96 and 7.92 pixels. The numbers and names on a plot's own axes, the names of `boxplot()`'s boxes and of a factor's levels among them, are 10.5 pixels at full size where R has 12, and its title 14 where R has 14.4 (written as 14): the renderer's sizes, the same in every mode. `boxplot()`'s outliers are smaller than other symbols in a layout in R, with a radius of 1.86 points in two rows and columns and 1.18 in three; Rill draws them as `points()` does, 2.24 and 1.78.

**Drawn positions.** `legend()`'s sizes and positions are added up plainly from the lengths of its parts, `qqplot()` reads the longer sample on the straight line between two neighbours at an exact fraction of the way (a place that falls on a value gives that value, where R can add a rounding error's part of the next one: 0 beside 1e16 gives 0, R 35.5; 0 beside `Inf` gives 0, R `Inf`), and `par()`'s margins convert between lines and inches as lines times line height over units per inch. Returned positions can differ from R's in the last digits. The last printed digit of `legend()`'s `text$x` can differ by one where the sum falls on a rounding tie. An error inside an argument that is only drawn, as in `barplot(1:3, main = stop("m"))`, leaves `par("usr")` as it was; R has opened the window by then. With `add = TRUE, ann = TRUE`, `boxplot()` writes a new axis title below the old one, where R writes one over the other.

Environment differences are not deviations. Where the corpus oracle and another R build disagree because of the platform, as in case mapping through different glibc versions, Rill follows the oracle. Locale-sensitive checks state the glibc version they ran on.

## 15. The first hour of R

William tried Rill on Nov 30 2026 and his first five commands mostly failed: `summary`, `sd`, `plot`, and `z*z` on a matrix. The corpus measured depth, while a newcomer meets breadth first. This list is what someone types in the first hour of an introductory course, and the roadmap is ordered by it where dependencies allow.

- **The corpus.** `rill-tests/first-hour/test_1.R` holds one case per item, recorded from R 4.5.3. Item 0 is the webR demo script, Rill's top acceptance target, which must run end to end in the R notebook by Dec 8 2026. The file is not in `SCOPE.json`: most items fail today, and a KNOWN row for each would only restate this table. An item moves into the scoped corpus with the PR that makes it exact.
- **The tiers.** `python3 rill-tests/coverage.py rill-tests/first-hour/test_1.R` reports three tiers:
  - *parses*: Rill's parser accepts the case;
  - *runs*: it reaches R's exit status with no refusal and no host error;
  - *exact*: stdout, stderr and status equal R's byte for byte.
- **Every Rill PR body** quotes the line as "first hour: parses P / runs R / exact E of 100". The PR says which items it moves, and never lowers a number without saying why.
- **Today** (track/r at 730be3a3, plain-Python runner): parses 100 / runs 45 / exact 45 of 100. One case needs a compiled engine module, which the plain-Python runner doesn't load.

| # | Case | Tier on track/r 730be3a3 | Where the gap is closed |
|---|---|---|---|
| 0 | `webr-demo` | parses | `lm` (A4) and `plot`/`abline` (A5) |
| 1 | `arithmetic` | exact |  |
| 2 | `precedence` | exact |  |
| 3 | `assign` | exact |  |
| 4 | `print-and-cat` | exact |  |
| 5 | `math-functions` | exact |  |
| 6 | `rounding` | exact |  |
| 7 | `c-vector` | exact |  |
| 8 | `vector-arithmetic` | exact |  |
| 9 | `sum-mean` | exact |  |
| 10 | `min-max-range` | exact |  |
| 11 | `sd-var` | exact |  |
| 12 | `summary-vector` | exact |  |
| 13 | `quantile` | exact |  |
| 14 | `colon-seq` | exact |  |
| 15 | `rep` | exact |  |
| 16 | `index-positive` | exact |  |
| 17 | `index-negative` | exact |  |
| 18 | `index-logical` | exact |  |
| 19 | `assign-into` | exact |  |
| 20 | `names` | exact |  |
| 21 | `sort-order` | exact |  |
| 22 | `unique-table` | parses | `table` (A3) |
| 23 | `cumulative` | exact |  |
| 24 | `logical-ops` | exact |  |
| 25 | `comparison` | exact |  |
| 26 | `any-all` | exact |  |
| 27 | `na` | exact |  |
| 28 | `types` | parses | `class` (#3123) |
| 29 | `conversion` | exact |  |
| 30 | `strings` | exact |  |
| 31 | `paste` | exact |  |
| 32 | `sprintf` | exact |  |
| 33 | `strsplit-grepl` | parses | regex (A3) |
| 34 | `factor` | parses | factor and dimnames printing (A1) |
| 35 | `factor-levels` | exact |  |
| 36 | `list` | exact |  |
| 37 | `list-modify` | parses | `$<-` on lists (A1), then `str` (#3150) |
| 38 | `matrix` | exact |  |
| 39 | `matrix-index` | parses | matrix arithmetic (#2851) |
| 40 | `matrix-arith` | parses | matrix arithmetic (#2851) |
| 41 | `cbind-rbind` | exact |  |
| 42 | `solve-det` | parses | engine module (CLI runs it) |
| 43 | `apply` | parses | `apply`, `rowSums` (A3) |
| 44 | `data-frame` | exact |  |
| 45 | `df-columns` | exact |  |
| 46 | `df-rows` | exact |  |
| 47 | `df-new-column` | parses | `$<-` on data frames (A3) |
| 48 | `str-summary-df` | parses | `str` (#3150) and `summary.data.frame` (A3) |
| 49 | `head-tail` | exact |  |
| 50 | `iris` | parses | datasets (#3120) |
| 51 | `mtcars-subset` | parses | datasets (#3120) |
| 52 | `tapply-aggregate` | parses | `tapply`, `aggregate`, `with` (A3) |
| 53 | `with` | exact |  |
| 54 | `if-else` | parses | control flow and closures (A1) |
| 55 | `ifelse` | parses | control flow and closures (A1) |
| 56 | `for` | parses | control flow and closures (A1) |
| 57 | `for-accumulate` | parses | control flow and closures (A1) |
| 58 | `while` | parses | control flow and closures (A1) |
| 59 | `function` | parses | control flow and closures (A1) |
| 60 | `function-defaults` | parses | control flow and closures (A1) |
| 61 | `function-return` | parses | control flow and closures (A1) |
| 62 | `sapply-lapply` | parses | control flow and closures (A1) |
| 63 | `vapply-map` | parses | control flow and closures (A1) |
| 64 | `switch` | parses | control flow and closures (A1) |
| 65 | `seq-along` | parses | control flow and closures (A1) |
| 66 | `repeat-break` | parses | control flow and closures (A1) |
| 67 | `stop-trycatch` | parses | control flow and closures (A1) |
| 68 | `warning` | exact |  |
| 69 | `error` | exact |  |
| 70 | `set-seed-runif` | parses | RNG (A3) |
| 71 | `rnorm-sample` | parses | RNG (A3) |
| 72 | `distributions` | exact |  |
| 73 | `t-test` | parses | models and tests (A4) |
| 74 | `cor-cov` | parses | `cor` (#3148) |
| 75 | `lm-simple` | parses | models and tests (A4) |
| 76 | `lm-summary` | parses | models and tests (A4) |
| 77 | `predict` | parses | models and tests (A4) |
| 78 | `residuals` | parses | models and tests (A4) |
| 79 | `anova` | parses | models and tests (A4) |
| 80 | `chisq` | parses | models and tests (A4) |
| 81 | `cut` | exact |  |
| 82 | `round-trip-numbers` | exact |  |
| 83 | `integer-overflow-big` | exact |  |
| 84 | `special-values` | exact |  |
| 85 | `ls-rm` | exact |  |
| 86 | `nchar-rev-string` | parses | printing and `ls` (A1) |
| 87 | `which-max` | exact |  |
| 88 | `percent-in` | exact |  |
| 89 | `seq-len-numeric` | exact |  |
| 90 | `matrix-dimnames` | parses | factor and dimnames printing (A1) |
| 91 | `outer` | exact |  |
| 92 | `do-call` | parses | control flow and closures (A1) |
| 93 | `mapply` | parses | control flow and closures (A1) |
| 94 | `format` | parses | `format` (A3) |
| 95 | `round-print-digits` | exact |  |
| 96 | `dates` | parses | dates (A3) |
| 97 | `read-csv-text` | exact |  |
| 98 | `table-two-way` | parses | `table` (A3) |
| 99 | `boxplot-hist` | parses | graphics (A5) |

## 16. Scope promise

Rill runs **R user scripts in base R**, plus **our own implementations of key packages**, written from their docs and the oracle or ported from their MIT/BSD source with attribution (§2). The goal is to **load pure-R CRAN packages unmodified**: those with no `src/` directory and no compiled code (William, Nov 30 2026, 2:31 PM PST: "If it is feasible we should", just as pure-Python PyPI packages run). This comes after the first-hour list and closures/S3 (§3), without displacing either.

**What it rules out.** There is no R C API (TERR's lesson: supporting compiled packages dictates the whole object layout). So compiled CRAN code (Rcpp, `.Call`/`.C`/`.External`, `dyn.load`) is out. A compiled package gives an honest "not supported" message that names it, unless we reimplement it (data.table as-is, for example, or the compiled half of most modelling packages).

**Feasibility: what Rill needs first.**
- namespaces and `loadNamespace`/`library`/`requireNamespace`;
- environments as first-class values, and S3 dispatch (S4 where a target package needs it);
- lazy loading of a package's `R/` sources in collation order;
- resolving DESCRIPTION `Imports`/`Depends`, and `sysdata`;
- fetching and caching packages through the same path as Python packages (pkgset): fetched on first `library()`, cached, and verified by hash.

**Milestones.** Three popular pure-R packages, each checked from CRAN's metadata (no `src/`, NeedsCompilation: no) before work starts: R6 (classes in plain R), zeallot, and one small utility package chosen at that time. magrittr (2.0+) and glue ship C code, so they would need our own implementations instead.

## 17. Prior art

These notes come from the projects' docs and published reports only (§2).

| Project | What it is | What we take |
|---|---|---|
| TERR (TIBCO) | R rebuilt from scratch | Supporting compiled packages forced the object layout (useR! 2015). Hence §16: no C API. |
| miniR (Rust, MIT) | A reimplementation that reports how many CRAN packages load | Report coverage in tiers: parses / runs / correct (§15's tiers). |
| go-embedded-r (Go, BSD) | A clean-room reimplementation with a pinned GNU R oracle; 7,025 recorded expectations | It checks `.Random.seed` as well as the samples, and compares special functions against high-precision math. We do both (§18). Its expectations are being evaluated as an extra, non-scoped corpus, with attribution. |
| webR | GNU R compiled to wasm (GPL; used by Quarto Live and Shinylive) | The browser baseline we measure against (§19). Its source is off limits. |
| CoqR | A mechanized R nucleus | A reference for the language's core semantics, read as a paper. |
| Patsy's R comparison | Formula semantics | `y1 + y2 ~ x` means the SUM as the response in R. The model PRs test it (§18). |

## 18. Correctness checks beyond the corpus

- **RNG.** The next RNG PR adds corpus cases that record `.Random.seed` after each call, as well as the samples (the first-hour RNG items record samples only).
- **Special functions and distributions.** These are checked against high-precision (200-bit) references by an independent checker, and R's own inexact values are documented in §14.
- **Models.** The model PRs add corpus cases that check `model.frame()` and `model.matrix()` against R before the coefficients, then `predict()` on new data, including `y1 + y2 ~ x`, interactions, factors and the intercept. (The first-hour `lm` items cover the newcomer's calls only.)
- **Mutation and property tests.** A standing mutation run over `lib/_rill` runs on a spot VM. Property tests check round trips (parse/deparse, format/as.numeric), recycling laws and sort/order.
- **Audits.** Codex audits are filed as public `audit` issues. Every Rill fix PR says "Fixes #N" or "Part of #N", and the open/closed count per area is the tally.

## 19. The webR benchmark (planned; runs once the R notebook exists)

- **Case 1** is webR's docs example: `fit <- lm(mpg ~ am, data=mtcars); summary(fit)`. William measured webR's own page in DevTools with no throttling and the cache off: 42 requests, 13.3 MB transferred (22.4 MB of resources), R.wasm 12.4 MB, finished in 2.26 s cold.
- **Case 2** is the webR demo script (first-hour item 0). webR's run: 11 requests, 13.0 MB transferred, finished in 1.08 s warm.
- **Harness.** We extend `bench/browser/run.mjs`, which already runs Sagebrush against Pyodide in headless Chromium. It gets a webR target, loaded from its CDN as a black box, and an R cell on our notebook page.
- **Metrics,** with the same method as William's:
  - requests, transferred bytes and resource bytes;
  - time from navigation to the first printed result, cold and warm, with the cache off;
  - the time to re-run after one input changes;
  - numerical agreement with the native oracle.
  
  Sizes are reported twice: the full page, and Rill's own cost (the R chunk plus `lib/_rill`) on top of the shared Sagebrush runtime.

## 20. Overlap with what Sagebrush already does

Rill runs as Python in the same worker as the rest of Sagebrush, so R functions that Sagebrush already implements well are cheap to wire up. William, Nov 30 2026: port them early. Each candidate's licence is checked before any of its source is read (§2). Implementing a GPL package's documented API on our own engine is fine.

| R function or package | Sagebrush implementation | Glue effort | How common |
|---|---|---|---|
| reticulate (Apache-2.0): `import()`, `py$`, vectors, data frames to and from pandas, matrices to and from numpy | Rill already runs in the Python worker | medium | high (and caracas builds on it) |
| `solve`/`qr`/`chol`/`eigen`/`svd`/`det` | engine nd, numpy linalg | low | high |
| the d/p/q distribution families | scipy-side code, mpmath for references | low to medium | high |
| `integrate`, `uniroot`, `optimize`, `optim` | scipy.optimize / quad paths | medium | medium |
| `D()`/`deriv()` symbolic derivatives; caracas, Ryacas | the symbolic engine | medium | medium |
| `polyroot`, polynom | numpy roots / Sage polynomials | low | low to medium |
| `fft` | the engine's FFT | low | medium |
| `choose`, `factorial`, `gamma`, `beta` | math / mpmath | low | high |
| gmp (bigz/bigq), Rmpfr | Python ints/fractions, mpmath | medium | low |
| Matrix (sparse), expm | scipy.sparse, scipy expm | medium | low to medium |
| deSolve | our ODE solvers | medium | low to medium |
| numbers, primes, partitions, combinat | Sage-side number theory | low | low |
| igraph's R API | Sage graph theory | high | medium |
| gsl, hypergeo, elliptic | mpmath | low to medium | low |
| pracma | the MATLAB numeric library | medium | low to medium |

Order after the first-hour list: the cheap and common rows first (linear algebra, distributions, `choose`/`gamma`, `fft`), then reticulate, then the rest by demand.
