// Demo layer over the D4 core (the core files in ../core/ are byte-identical to D4 r14; see core/D4R14-SHA256SUMS).
// DemoMachine records, per unit, the OUTPUT EVENTS a renderer needs: every emitted token, plus structural markers the
// core consumes and drops (brace groups, environments, section titles, labels and refs, verbatim text, the document
// class). Markers are plain objects; tokens are the core's integers. Each unit carries its events (unit.ev), so the D4
// incremental layer reuses a converged suffix's events together with its units.
// incremental-demo.mjs is core/incremental.mjs with only its two import lines changed (to this module).
import { isCodeEnv, utf8len } from "./sagetex.mjs";
import { Machine as CoreMachine, Intern, BoundError, StopError, setCurrentIntern, DEFAULT_LIMITS, CAT, mkChar, isCs, catOf, codeOf, SPACE_TOK, meaning } from "../core/machine.mjs";
import { boxPackage, needsSaying } from "./packages.mjs";
import { JOURNAL_NAMES } from "./symbols.mjs";

export { Intern, BoundError, StopError, setCurrentIntern, DEFAULT_LIMITS, CAT, mkChar, isCs, catOf, codeOf, SPACE_TOK, meaning };
// (the formats LaTeX defines for headings' and items' numbers and items' labels, which the renderer fills in: markFormat)
const FORMAT_LIST = ["thechapter", "thesection", "thesubsection", "thesubsubsection", "theparagraph", "thesubparagraph", "theenumi", "theenumii", "theenumiii", "theenumiv", "labelenumi", "labelenumii", "labelenumiii", "labelenumiv", "thefootnote", "thempfootnote", "thepart"];
const FORMAT_NAMES = new RegExp("^(" + FORMAT_LIST.join("|") + ")$");

// every name counts as "known": an undefined control sequence is EMITTED (the renderer decides how to show it)
// instead of being dropped with E-UNDEF-CS
const ALL_KNOWN = { has: () => true };
const VERBATIM = new Set(["verbatim", "verbatim*", "Verbatim", "lstlisting", "minted", "comment", "filecontents", "filecontents*",
  "pycode", "pyblock", "pysub", "pyverbatim", "pyconsole", "sageblock", "sagesilent", "sagecommandline", "sageexample", "sageverbatim", "sympycode", "pylabcode",
  "magmablock", "magmasilent"]);
// (Magma's names, a Sagebrush extension: a document that defines one itself uses its own, and ours is off for it)
const MAGMA_ENVS = new Set(["magmablock", "magmasilent"]);
const MAX_VERB = 1 << 20;   // characters kept from one verbatim block
// s03 (William's report: a self-recursive \newcommand hung the page): every machine also stops at a WALL-CLOCK bound
// (checked at the core's own poll points, every pollEvery work units) and at an output-event bound; both stop the
// expansion with a bound error, shown as a banner, instead of running until the page's 15 s watchdog
const TIME_LIMIT_MS = 2500;
const MAX_EVENTS = 3000000;
const PMARK = 16;
// (natbib loaded: whether by number, and its settings defined; and its \natexlab, a macro that drops its argument by number:
//  Machine's sb@setcitestyle. achemso's labels are printed as they are, letters too)
// (how REVTeX's class options cite, as pdflatex does for some 640 lists of them: soc, AIP's, AAPM's or SOR's raised numbers, and
//  auth, their style with authors' names; j, the journal that counts, the first the class knows (revtex4: the last in its own order,
//  rmp always); ay, by author and year)
export const revMode = (cls, opt) => {
  const o = String(opt).split(",").map((x) => x.trim()), v = cls.slice(6), old = v === "4";
  const soc = old ? "" : v === "4-1" ? (o.includes("aip") ? "aip" : "") : o.find((x) => /^(aip|aapm|sor)$/.test(x)) ?? "";
  const m = o.filter((x) => /^(author-(year|numerical)|numerical)$/.test(x)), auth = !!soc && soc !== "aapm" && /^a/.test(m.at(-1) ?? "");
  const j = soc ? "" : old ? (o.includes("rmp") ? "rmp" : o.includes("prb") && !o.some((x) => /^pr([cdel]|stab)$/.test(x)) ? "prb" : "") : o.find((x) => (v === "4-1" ? /^(pr[a-el]|prst(ab|per)|rmp)$/ : /^(pr[a-elx]|prab|prper|prapplied|prfluids|prmaterials|physrev|rmp)$/).test(x)) ?? "";
  return { soc, auth, j, ay: j === "rmp" || (auth && !m.includes("author-numerical")) };
};
const natLoad = (m, num, els) => { m.setS("sb:natnum", num ? "1" : "", true); for (const nm of ["setcitestyle", "citestyle", "bibpunct", ...(els ? ["biboptions"] : [])]) m.setS("m:" + nm, m.getS("m:sb@" + nm), true); };
const natLab = (m, g) => m.defineMacro("natexlab", meaning("macro", { pre: [], delims: [[]], body: m.getS("sb:natnum") ? [] : [mkChar(PMARK, 1)], long: false, prot: false }), g);
const SAGE_MAX_CODE = 65536;   // UTF-8 bytes of one \sage / \sageplot argument (plan r4 section 8: 64 KiB per item)
// source positions, for keeping the source and the preview in sync: each line of the main file that yields a token
// marks its start offset ({k: "pos", at, ep}). ep is the pipeline's run (setPosEpoch): the incremental layer reuses
// events of unchanged units, and the pipeline shifts their offsets past the edit (pipeline.mjs)
// a short argument that ran away (a \par or the end of the input inside it): thrown by the demo readers, caught by
// the innermost primitive's guard (guardRunaway), which drops the command and marks {k:"err", code:"runaway"}
class RunawayArg extends Error { constructor(text) { super("runaway argument"); this.text = text; } }
// which arguments LaTeX's kernel reads \long (they may hold paragraphs; the core's readers serve them), per argument
// in the order the primitive reads them (csArg, readArgString, readArgShortRaw, readOptRaw each take the next; an
// optional argument that isn't there takes its place too); a primitive not here, and any argument past the list, is
// short. (The core's readArgRaw, which reads bodies, is the core's own: long.)
//   \footnote[n]{text}: \@xfootnote[#1] is short, \@footnotetext#1 long
//   \caption[short]{text}: \long\def\@caption#1[#2]#3
//   \thanks{text}: long (its [..], not the kernel's, read as long too)
//   \newcommand{\cs}[n][default]{body}: \new@command#1 and \@newcommand#1[#2] are short, \@xargdef's [#3] long
//   (\newenvironment{name}[n][default]{begin}{end}: name, [n] and [default] short (\@newenvb), so not listed)
const L = true, S = false;
// (secnumdepth and tocdepth by class, as TeX Live 2025's classes set them)
export const depthOf = (cls) => (/^(book|report|scrbook|scrreprt)$/.test(cls) ? 2 : cls === "memoir" ? 1 : 3);
// (tocdepth where it differs: llncs lists no sections and no figures; the AMS classes', acmart's and mnras's are lower)
export const tocDepthOf = (cls) => (cls === "llncs" ? 0 : /^(amsproc|amsbook)$/.test(cls) ? 1 : /^(amsart|acmart|mnras)$/.test(cls) ? 2 : depthOf(cls));
// (the classes with chapters: amsbook's secnumdepth is 3 all the same)
export const hasChapters = (cls) => depthOf(cls) < 3 || cls === "amsbook";
// (the classes whose parts are numbered 1, 2; the others' I, II)
export const ARABIC_PART = /^(ams|beamer|acmart|mnras)/;
// (TeX Live's document classes, the ones papers and notes use, by name (from its file lists, not their code): a
//  \documentclass naming none of them is looked for beside the .tex as \input looks, and, not there, latex check warns,
//  as pdfLaTeX stops at "File `x.cls' not found" (#5850). A class missing from this list is only a warning, never more;
//  a name here must be a TeX Live file, or a missing class goes unsaid (review of #10220: ones not in its catalog dropped))
const TEXLIVE_CLASSES = new Set(("article report book letter slides proc minimal ltxdoc ltxguide ltnews l3doc " +
  "amsart amsbook amsproc amsdtx amsldoc scrartcl scrreprt scrbook scrlttr2 memoir beamer standalone subfiles " +
  "extarticle extreport extbook extletter extproc artikel1 artikel2 artikel3 rapport1 rapport3 boek boek3 brief " +
  "elsarticle revtex4 revtex4-1 revtex4-2 IEEEtran IEEEconf acmart llncs mnras achemso nature " +
  "aomart tufte-book tufte-handout elegantbook elegantpaper elegantnote yathesis moderncv " +
  "exam examdesign flashcards leaflet octavo novel screenplay combine powerdot prosper seminar ffslides tikzposter " +
  "a0poster sciposter beamerswitch dinbrief isodoc newlfm " +
  "ucthesis uwthesis lni ctexart ctexrep ctexbook ctexbeamer jarticle jbook jreport ujarticle ujbook ujreport " +
  "ltjsarticle ltjsbook ltjarticle ltjbook bxjsarticle bxjsbook ltugboat ltugproc").split(" "));
const ARG_MODES = new Map([["footnote", [S, L]], ["footnotetext", [S, L]], ["caption", [L, L]], ["thanks", [L, L]],
  ...["newcommand", "renewcommand", "providecommand", "DeclareRobustCommand"].map((n) => [n, [S, S, L]])]);
function guardRunaway(name, fn) {
  const modes = ARG_MODES.get(name) ?? null;
  return function (t) {
    (this.argFrames ??= []).push({ modes, i: 0, long: false });
    try { return fn.call(this, t); }
    catch (e) { if (!(e instanceof RunawayArg)) throw e; this.mark({ k: "err", code: "runaway", name: name.replace(/^sb@/, ""), text: e.text }); }
    finally { this.argFrames.pop(); }
  };
}
// (a \\bibliography's .bib names asked for: the host reads at most 64 files, inputs.ts INPUT_BOUNDS.files)
export const BIB_NAMES = 64;
// (the commands a class defines and the renderer draws, for \ifdefined, \let and \providecommand as LaTeX has them: the
//  astronomy classes' journals; a title block's, from the chunk that draws it (frontmatter.mjs), addClassNames)
const CLASS_NAMES = [[/^(mnras|aastex[67]\d*)$/, JOURNAL_NAMES]];
export function addClassNames(rows) { CLASS_NAMES.push(...rows); }
let POS_EPOCH = 0;
export function setPosEpoch(n) { POS_EPOCH = n; }
// PythonTeX (a), plan r3.1: the results pass's (engine/pythontex.mjs) read-back, called on the machine with each item's
// marker and where it was read (and with none for \printpythontex); null in the source pass, which reads nothing back
let PY = null;
export function setPyResults(p) { PY = p; }
// \input, \include (William's L4, Nov 2: they were silently ignored): each name given to the host's resolver
// (setInputResolver: as TeX finds a file, from the .tex's folder, images.ts texCandidates) for a key of the files
// snapshot, or why there is none; read from the snapshot, never fetched here. Each \input marks {k:"inref", name} (the
// host gathers the files to read from them) and, when nothing is read, a visible note {k:"err", code:"input"}: a
// file not found or refused, or nested deeper than INPUT_NEST (a cycle)
// (and \bibliography: the host's \jobname, whose .bbl, made by BibTeX beside the .tex, is read as \input reads)
let INPUT_RESOLVE = null, INPUT_JOB = null;
// (the commands the host draws though this machine doesn't define them: the math renderer's (render.mjs setKatex), for
//  \let to them, core/machine.mjs extMean; none until it is set)
let EXT_KNOWN = null;
export function setExtKnown(f) { EXT_KNOWN = f; }
// ---- package and class commands: the one way a package's or class's own commands are added (staff rule, Dec 2026).
// A command a package (or class) defines is defined when the document loads that package (\usepackage, \RequirePackage)
// or class (\documentclass), as LaTeX defines it, and only if the document hasn't defined that name already
// (\providecommand's rule): a document's \newcommand before the \usepackage is kept, one after it is LaTeX's "already
// defined", its \renewcommand its own. Without the package, the name stays undefined (what the renderer draws, if
// anything, as before). Register with packageCommands({ packages: ["xspace"], classes: [/^revtex/], commands: { name:
// function (t) {...} } }): each command a primitive, called with the machine as this.
const PKG_CMDS = [];
// (registered through implied.mjs's packageCommands, which installs the class and package table first: importing the
//  API is what brings the table, so a chunk can't register without it; this one refuses before the table is there)
export function registerPackageCommands(spec) {
  if (!IMPLIED) throw new Error("packageCommands: import it from ./implied.mjs (the implied-loads table isn't installed)");
  // (each command guarded as the machine's own are: an unfinished argument drops the command, never the text after it)
  PKG_CMDS.push({ ...spec, commands: Object.fromEntries(Object.entries(spec.commands || {}).map(([cs, fn]) => [cs, guardRunaway(cs, fn)])) });
}
// (the packages a class or package loads itself, so their registered commands are defined with it: implied.mjs, from
//  pdfLaTeX's own file list for each (scripts/latex-implied-loads.mjs), each list already whole;
//  a class's options as the document gives them change that: "cls:acmart[natbib=false]" is "-natbib")
// (the table itself is implied.mjs, out of the main group: it installs itself when imported, and a chunk that
//  registers commands (packageCommands) imports it first; with nothing registered, nothing reads it)
let IMPLIED = null;
export function setImplied(t) { IMPLIED = t; }
// (only this counter needs an expansion request retained for a lazy layout renderer)
const LAZY_COUNTER = "algorithm";
// (a pseudocode list's line number, numbered by the renderer: \setcounter{ALG@line}{9} between two rows is passed on to
//  it, once the package is loaded; without it the counter is undefined, as in LaTeX)
const LINE_COUNTERS = { __proto__: null, "ALG@line": "algpseudocode", "ALC@line": "algorithmic" };

export function impliedBy(kind, name, opts = "") {
  if (!IMPLIED) return [];
  const out = new Set((IMPLIED[kind + ":" + name] || "").split(" ").filter(Boolean));
  if (kind === "cls") for (const o of opts.split(",").map((x) => x.replace(/\s+/g, "")).filter(Boolean))
    for (const d of (IMPLIED["cls:" + name + "[" + o + "]"] || "").split(" ").filter(Boolean)) d[0] === "+" ? out.add(d.slice(1)) : out.delete(d.slice(1));
  return [...out];
}
const owns = (spec, kind, name) => kind === "pkg" ? (spec.packages || []).includes(name) : (spec.classes || []).some((c) => (typeof c === "string" ? c === name : name.search(c) >= 0));
// (the document's own packages: read while LOCAL_STY is on; the names read, for the pipeline, which renders the document
//  again without them when one of them takes the expansion past a bound, pipeline.mjs)
let LOCAL_STY = true, STY_READ = [];
// (the names url defines, and those hyperref adds)
const URL_ONLY = ["url", "path", "Url", "urldef", "DeclareUrlCommand"], URL_HREF = [...URL_ONLY, "href"], BOTH = [...URL_HREF, "nolinkurl"];
// (who defines them, as pdflatex reports \ifdefined\href and \ifdefined\url just after loading each, and which of
//  hyperref and url each loads itself (its \listfiles, as implied.mjs has it): classes that load hyperref themselves
//  (beamer, acmart, mnras, AASTeX) give both, revtex4-1 and -2 give both with url alone; revtex4 gives url's \url (its \href reads % as a comment); achemso loads url (llncs's own \url reads
//  % as a comment, so it isn't this one); among packages, hyperref and doi give both, and url, xurl, biblatex and uri
//  give \url. A later \usepackage of one it loads is nothing, as in LaTeX, with or without implied.mjs's table)
export const URL_CLASSES = [[/^(beamer|acmart|mnras|aastex\d*)$/, BOTH, ["hyperref", "url"]], [/^revtex4-[12]$/, URL_HREF, ["url"]], [/^revtex4$/, URL_ONLY, ["url"]], [/^achemso$/, URL_ONLY, ["url"]]];
export const URL_PACKAGES = [[/^hyperref$/, BOTH, ["url"]], [/^(doi|bookmark)$/, BOTH, ["hyperref", "url"]], [/^(xurl|biblatex|uri)$/, URL_ONLY, ["url"]], [/^url$/, URL_ONLY, []]];
// ---- a package's commands this machine reads itself (\citep, \cref, \eqref, \py, ...). Until the document loads the
// package (or a class or package that loads it) the name is undefined, as in LaTeX: \newcommand, \providecommand,
// \ifdefined and \@ifundefined see nothing there, and the document's own definition is the one used. A use nobody
// defined is still read as the package's (Machine.step), so a draft without its \usepackage shows its citations.
// (each package, then its names; "!": not one the document defined before the package, which then leaves it with an
//  "already defined" error of its own; loading replaces the others, as pdflatex's \meaning shows)
const OWNED = ("amsmath eqref/natbib citep citet/cleveref cref Cref/nameref nameref/hyperref !autoref hyperlink hypertarget/needspace !needspace !Needspace/" +
  "listings !lstinline/fancyvrb Verb DefineShortVerb UndefineShortVerb/minted mintinline/shortvrb MakeShortVerb DeleteShortVerb/tcolorbox tcbuselibrary/" +
  "pythontex !py !pyc !pys !pyb printpythontex/import !import !subimport !inputfrom !subinputfrom !includefrom !subincludefrom/subfiles !subfile/hyperlink hyperlink/Cref !Cref").split("/").map((x) => x.split(" "));
// (who else loads each, as pdflatex reports \ifdefined of the names just after loading it (TeX Live 2025): classes, then
//  packages, "names>loads>options:adds", or removes, "-", the last one given deciding; "@": loaded at \begin{document}.
//  Here, not asked of implied.mjs, which the main group doesn't have. memoir has a \hyperlink of its own, and provides \Cref)
const OWNERS = ("ams(art|book|proc)>amsmath>nomath:-amsmath/beamer>amsmath hyperref>noamsthm:-amsmath/" +
  "acmart>amsmath natbib hyperref>natbib=false:-natbib>natbib|natbib=true:natbib/revtex4(-[12])?>natbib>amsmath:amsmath/" +
  "elsarticle>natbib>nonatbib:-natbib/mnras>hyperref>usenatbib:natbib/achemso|emulateapj|har2nat>natbib/aastex\\d+|tufte-.*>natbib hyperref/" +
  "jmlr>amsmath natbib hyperref/aomart|cas-[ds]c>amsmath hyperref/amsdtx|ltxdoc>doc/l3doc>amsmath hyperref fancyvrb shortvrb/" +
  "memoir>nameref needspace shortvrb hyperlink @Cref/subfiles>import/apa7|powerdot|attachfile|bookmark|doi|footnotebackref|pdfcomment>hyperref/" +
  "yathesis|mathtools|auto(break|num)|breqn|chemformula|empheq|glossaries(-extra)?|kpfonts|mhchem|nccmath|new[pt]xmath|physics>amsmath/hyperref>nameref/" +
  "biblatex>>natbib=false:-natbib>natbib|natbib=true:natbib/fvextra|fancyvrb-ex|minted|pythontex>fancyvrb/" +
  "listingsutf8|pythonhighlight|showexpl>listings/mdframed>needspace/doc>shortvrb @hyperref>nohyperref(=true)?|hyperref=false:-@hyperref>hyperref(=true)?|nohyperref=false:@hyperref/" +
  "tcolorbox>>most|all:amsmath listings>many|theorems:amsmath>listings|listingsutf8|documentation:listings>all|minted:minted>all|documentation:hyperref").split("/").map((x) => x.split(">"));
export function setLocalSty(on) { LOCAL_STY = !!on; STY_READ = []; }
export function localStyRead() { return STY_READ.slice(); }
export function setInputResolver(f, jobname = null) { INPUT_RESOLVE = f; INPUT_JOB = typeof jobname === "string" && jobname ? jobname : null; }
const INPUT_NEST = 16;

// (the counters the renderer numbers itself; SECTIONS, of those, the ones the machine steps alike)
const SECTIONS = new Set(["part", "chapter", "section", "subsection", "subsubsection", "paragraph", "subparagraph"]);
const CELL_ENDS = new Set(["\\", "tabularnewline", "cr", "crcr"]);
// (commands whose argument is rows, and commands whose argument is one line of text: how many arguments come before it)
const CELL_COMMANDS = new Map("substack shortstack makecell thead matrix pmatrix cases".split(" ").map((n) => [n, 0]));
const BOX_COMMANDS = new Map([..."mbox makebox fbox framebox hbox text llap rlap clap".split(" ").map((n) => [n, 0]), ..."raisebox colorbox scalebox rotatebox sbox savebox".split(" ").map((n) => [n, 1]), ["fcolorbox", 2], ["resizebox", 2]]);
// (what loads amsmath)
const AMSMATH = "pkg:amsmath pkg:mathtools pkg:empheq cls:amsart cls:amsbook cls:amsproc cls:beamer cls:acmart".split(" ");
// (an event that shows nothing: a space, a source line's start)
const blank = (e) => e === SPACE_TOK || e?.k === "pos";
// (a group that is part of a formula and ends with it at the latest: the formula, \left...\right, and \bgroup in it)
const isMath = (g) => g?.kind === "math" || g?.kind === "left", inFormula = (g) => isMath(g) || !!g?.let;
// (what ends with the cell, the environment or the argument around it: that, and any other \bgroup without its \egroup)
const isOpen = (g) => isMath(g) || !!g?.named;
const AT_TOK = mkChar(CAT.OTHER, 64), OPEN_TOK = mkChar(CAT.OTHER, 91), CLOSE_TOK = mkChar(CAT.OTHER, 93);
const CELL_ENVS = /^(?:tabular[xy]?|longtable|array|smallmatrix|(?:align|gather)ed|alignedat|split|subarray|CD|(?:tabular|[pbBvV]?matrix|(?:d?r|d)?cases|(?:fl)?align|alignat|gather|multline|eqnarray)\*?)$/;
// (how many arguments come before a table's columns: a width)
const specAt = (g) => +/^tabular[*xy]/.test(g.env);
// (a table's, whose cells are text)
const TEXT_CELLS = /^(?:tabular|longtable$)/;
// (environments that begin a paragraph or a display of their own: a formula left open before one ends there)
const NOT_IN_MATH = /^(?:itemize|enumerate|description|center|quote|quotation|verse|flushleft|flushright|(?:figure|table|equation|align|alignat|flalign|gather|multline|eqnarray)\*?)$/;
const LISTS = new Set(["tableofcontents", "listoffigures", "listoftables"]);
const STEP_FOLLOWED = new Set(["equation", "figure", "table", "footnote", "mpfootnote"]);
const LEVELS = [...SECTIONS];   // (part, level -1, first)
export const KOMA = /^scr(book|reprt|artcl)$/;
// (one run's clock, TeX's: read once, so \time is the same everywhere in it, an incremental run's too: the pipeline's,
//  which begins the document again when what it read has changed)
let CLOCK = null;
export const newClock = () => ({ at: new Date(), n: 0 });   // (n: how much of it was read, String(at)'s first letters: to the day, or the minute)
export function setClock(c) { CLOCK = c; }
export const clockMoved = (c) => String(new Date()).slice(0, c.n) !== String(c.at).slice(0, c.n);
// (the classes that print today's date for a title without a \date; and those whose title block isn't \maketitle's, or
//  has fields given once each: theirs are typeset where they are written)
const NO_DATE = /^(?:ams(?:art|book|proc)|revtex.*|aastex.*|elsarticle|acmart|IEEEtran)$/, FIELDS_AT_ONCE = /^(?:aastex.*|elsarticle)$/;
const TITLE_COUNTS = /^(?:beamer$|tufte-|acmart$)/, TITLE_ONCE = /^(?:(?:ext)?(?:article|report|book)|ams.*|IEEEtran|proc)$/;
const DATE = { year: (d) => d.getFullYear(), month: (d) => d.getMonth() + 1, day: (d) => d.getDate(), time: (d) => d.getHours() * 60 + d.getMinutes() };
const isB = (t) => !isCs(t) && catOf(t) === CAT.BGROUP, isE = (t) => !isCs(t) && catOf(t) === CAT.EGROUP;
// (one group alone: its inside; a token list's parts between its commas, not those inside a group)
const strip = (l) => { if (l.length < 2 || !isB(l[0]) || !isE(l[l.length - 1])) return l; for (let k = 1, d = 1; k < l.length - 1; k++) { if (isB(l[k])) d++; else if (isE(l[k]) && --d === 0) return l; } return l.slice(1, -1); };
const commaParts = (l) => {
  const items = [[]]; let d = 0;
  for (const t of l) {
    if (isB(t)) d++; else if (isE(t)) d--;
    if (d === 0 && t === mkChar(CAT.OTHER, 44)) items.push([]); else items[items.length - 1].push(t);
  }
  return items;
};
const RENDER_OWNED = new Set([...SECTIONS, "equation", "figure", "table", "footnote", "mpfootnote", "enumi", "enumii", "enumiii", "enumiv", "page"]);
const NOT_YET = new Set(["relax", "protect"]);   // (what may stand between \global and its assignment)
// (the names a document prints, redefined or in another language: docnames.mjs's half of it, installed by the host
//  through render.mjs installDocNames; null until a document needs it)
let DOC_NAMES = null;
export function setDocNames(x) { DOC_NAMES = x; }
export class Machine extends CoreMachine {
  constructor(opts) {
    super(Object.assign({}, opts, { known: ALL_KNOWN }));
    this.extKnown = (name) => this.lentName(name) === undefined && !!EXT_KNOWN && EXT_KNOWN(name);
    // (a counter the renderer numbers itself: its value here is stale, so \arabic of it is left for the renderer, said)
    // (and a counter reset within one of them, \newcounter{ex}[enumi]: the renderer's resets never reach it here)
    this.rendererCounts = (name) => (RENDER_OWNED.has(name) && !SECTIONS.has(name)) || this.resetByRenderer(name);
    // (the same by register: \the of an alias or of \count n reaches the register, not the name)
    this.rendererReg = (n) => { for (const c of RENDER_OWNED) if (!SECTIONS.has(c) && this.counterReg(c) === n) return true; return false; };
    this.ev = []; this.nev = 0; this.deadline = Date.now() + TIME_LIMIT_MS; this.posFrontier = -1;
    this.mathToks = new Map([["(", "open"], ["[", "open"], [")", "close"], ["]", "close"], ["par", "close"], ["arraybackslash", "rows"],
      ..."centering raggedright raggedleft Centering RaggedRight RaggedLeft".split(" ").map((n) => [n, "lines"]), ..."left right middle".split(" ").map((n) => [n, n])].map(([n, k]) => [this.csTok(n), k]));
    this.installDemoPrimitives(); this.nwTok = this.csTok("numberwithin");
  }
  // Counter-dependent table templates cannot be replayed from already-expanded text. Retain one marker per
  // nested table group; ordinary documents and ungrouped row commands emit no additional events.
  columnCounter(n) {
    if (!this.ev || this.groups.length < 3 || !this.getS("ccreg:" + n)) return;
    let braces = 0;
    for (let k = this.groups.length - 1; k >= 0; k--) {
      const g = this.groups[k];
      if (g.kind === "brace") braces++;
      if (/^tabular(?:\*|x)?$/.test(g.env || "")) {
        if (braces >= 2) {
          const at = this.groups[this.groups.length - 1], seen = (this.columnCounterGroups ??= new WeakSet());
          if (!seen.has(at)) { seen.add(at); this.mark({ k: "colcounter" }); }
        }
        return;
      }
    }
  }
  // (TeX's date registers: today's until the document sets them)
  regGet(n) { this.columnCounter(n); return Object.hasOwn(DATE, n) && this.getS("r:" + n) === undefined ? this.clock(n) : super.regGet(n); }
  clock(n) { const c = (CLOCK ??= newClock()); c.n = Math.max(c.n, n === "time" ? 21 : 15); return DATE[n](c.at); }
  // (\year and the others set only where a number follows: siunitx's unit, \DeclareSIUnit\year{yr} and \SI{3}{\giga\year},
  //  is an argument of a command that isn't run here)
  step(t) {
    if (isCs(t) && !this.lastNoexpand && Object.hasOwn(DATE, this.intern.name(t)) && this.mean(t)?.n === this.intern.name(t)) {
      const u = this.skipSpacesX(), m = u !== null && isCs(u) && this.mean(u); if (u !== null) this.back(u);
      if (!(m ? /^(?:count|(?:math)?chardef)$/.test(m.type) || m.name === "count" : /^[-=+0-9'"`]$/.test(this.toks2str(u === null ? [] : [u])))) { this.put(t); return; }
    }
    // (a name of OWNED nobody defined, or a \let to one: read as its package reads it)
    if (isCs(t) && !this.lastNoexpand && this.mean(t) === undefined) {
      const nm = this.lentName(this.intern.name(t));
      if (nm !== undefined) { this.lent.get(nm).fn.call(this, this.csTok(nm)); return; }
    }
    super.step(t);
  }
  // (a title's \title or \date, t: kept where it names \today, itself or through a macro, and typeset where the title is
  //  printed, as LaTeX does, with the \today of then; true: kept, nothing to emit. beamer's furniture shows them before
  //  any title page, so there it is typeset here too)
  titleField(t, nm) {
    const cls = this.getS("sb:cls") ?? "";
    if (nm === "date") this.setS("sb:dated", 1, true);
    if (FIELDS_AT_ONCE.test(cls) || (cls !== "beamer" && this.getS("sb:titled")) || !(this.saysToday ??= [...this.files.values()].some((x) => x.includes("\\today")))) return false;
    const b = this.readOptRaw(), a = this.readArgRaw(), o = mkChar(CAT.OTHER, 91), c = mkChar(CAT.OTHER, 93);
    const ts = [...(b ? [o, ...b, c] : []), mkChar(CAT.BGROUP, 123), ...a, mkChar(CAT.EGROUP, 125)], late = this.namesToday(a, new Set()), k = "sb:late:" + nm;
    if (late) { this.charge(ts.length); this.reserve(ts.length * 4); }
    if (late || this.getS(k)) this.setS(k, meaning("data", { data: late ? ts : [] }), true);
    if (late && cls !== "beamer") return true;
    this.pushList(ts); return false;
  }
  namesToday(ts, seen) {
    for (const t of ts) {
      if (!isCs(t) || seen.has(t) || seen.size > 500) continue;
      seen.add(t); const m = this.mean(t);
      if (this.intern.name(t) === "today" || (m?.type === "xprim" && m.name === "today") || (/^l?macro$/.test(m?.type) && (this.namesToday(m.body, seen) || this.namesToday(m.dflt ?? [], seen)))) return true;
    }
    return false;
  }
  // (what \maketitle, or a \titlepage of beamer's, sets first: the fields kept for it, and today's date for a title
  //  without one)
  titleLate() {
    const out = [], cls = this.getS("sb:cls") ?? "", put = (nm, ts) => out.push(this.csTok("sb@put@" + nm), ...ts);
    for (const nm of ["title", "date"]) { const d = this.getS("sb:late:" + nm)?.data; if (d?.length && !(nm === "date" && /^(?:acmart|IEEEtran)$/.test(cls))) put(nm, d); }   // (those print no date)
    if (!this.getS("sb:dated") && !NO_DATE.test(cls)) put("date", [mkChar(CAT.BGROUP, 123), this.csTok("today"), mkChar(CAT.EGROUP, 125)]);
    return out;
  }
  regSet(n, v, global) { this.columnCounter(n); return super.regSet(n, v, global); }
  // (\numberwithin is seen here, not defined, so \ifdefined still says whether amsmath is loaded: seen: sb@numberwithin's own)
  emit(t, seen) { if (t === this.nwTok && !seen) { this.pushList([this.csTok("sb@numberwithin")]); return; } if (isCs(t)) { const nm = this.intern.name(t); if ((nm === "title" || nm === "date") && this.titleField(t, nm)) return; if (LISTS.has(nm)) this.listDepth(); } this.put(t); }
  // (tocdepth as a list of contents, figures or tables reads it, however it was set (\stepcounter, \c@tocdepth=1 in a
  //  group): passed on unless the renderer has it)
  listDepth() { const r = this.counterReg("tocdepth"), v = r < 0 ? 3 : this.regGet(r); if (v !== (this.getS("sb:tocd") ?? 3)) { this.setS("sb:tocd", v, true); this.mark({ k: "ctr", name: "tocdepth", v }); } }
  // (a table's or an alignment's cell is a group too: ended, and the next begun, at an & and a \\ of its own; so is a
  //  \substack's or a \shortstack's row, whose braces are the group here. \centering and the like make \\ a line of the
  //  cell's own text, to the cell's end or \arraybackslash)
  cellOf(t) {
    let n = this.groups.length - 1, lines = false; while (isOpen(this.groups[n])) lines = this.groups[n--].lines || lines;   // (what is unclosed ends with its cell)
    const g = this.groups[n], nm = this.nameOf(t);
    if (g?.kind !== "cell" && g?.kind !== "brace") return null;
    if (nm !== null ? !CELL_ENDS.has(nm) : catOf(t) !== CAT.ALIGN && !(g.env === "CD" && t === AT_TOK)) return null;
    if (g.kind === "brace") return this.argOwner(g, CELL_COMMANDS) ? g : null;
    return nm === "\\" && (lines || g.lines) ? null : g;
  }
  // (the group g ended and begun again: what \aftergroup kept in it is given back, to be read in the new one, as the box
  //  or the cell around it in LaTeX; what is kept there again goes on after it)
  reopen(g, next = false) {
    const after = next ? [] : g.after; if (!next) g.after = [];
    if (g.kind === "brace") { this.endGroup("brace", true); super.beginGroup("brace"); } else { this.endGroup(g.kind); this.beginGroup(g.kind); }
    const h = this.top(); h.at = g.at; h.env = g.env; h.again = !next;
    return after;
  }
  // (what stands before the braces g, its place, and how many of its arguments are between; looked for only so far back)
  argsBefore(g) {
    let i = g.at - 1, n = 0; const low = Math.max(0, i - 400);
    const back = (open, close) => { let d = 0; for (; i >= low; i--) { const e = this.ev[i]; if (close(e)) d++; else if (open(e) && --d === 0) { i--; return true; } } return false; };
    while (i >= low) {
      const e = this.ev[i];
      if (blank(e)) i--;
      else if (e === CLOSE_TOK) { if (!back((x) => x === OPEN_TOK, (x) => x === CLOSE_TOK)) break; }
      else if (e?.k === "c" && n < 2) { n++; if (!back((x) => x?.k === "o", (x) => x?.k === "c")) break; }
      else return { e, i, n };
    }
    return { e: null, i: -1, n };
  }
  // (whether the braces g are the argument that counts of one of these commands, {name: how many arguments come before it})
  argOwner(g, names) { const { e, n } = this.argsBefore(g); return names.get(this.nameOf(e)) === n; }
  // (text on one line, \mbox's or an l, c or r column's: $$ there is an empty formula, not a display)
  oneLine() {
    for (let k = this.groups.length - 1; k >= 0; k--) {
      const g = this.groups[k];
      if (g.kind === "brace") { const { e, n } = this.argsBefore(g), nm = this.nameOf(e); if (BOX_COMMANDS.get(nm) === n) return true; if (nm === "parbox" && n === 1) return false; }
      else if (g.kind === "cell") {
        if (!TEXT_CELLS.test(g.env)) return false;
        let d = 0, spec = "", n = specAt(g);
        for (let i = g.at, end = Math.min(this.ev.length, i + 400); i < end; i++) { const e = this.ev[i]; if (e?.k === "o") { if (d++ === 0) spec = ""; } else if (e?.k === "c") { if (--d === 0 && n-- === 0) break; } else if (d === 1 && typeof e === "number" && !isCs(e)) spec += String.fromCodePoint(codeOf(e)); }
        return /^[lcr|\s@!<>]*$/.test(spec);
      } else if (g.kind !== "semi") return false;
    }
    return false;
  }
  // (nothing in this row yet: spaces, rules and the row end's own [length] since the one before)
  atRowStart() {
    for (let i = this.ev.length - 1, low = Math.max(0, i - 60); i >= low; i--) {
      const e = this.ev[i], nm = this.nameOf(e);
      if (CELL_ENDS.has(nm)) return true;
      if (blank(e) || /^(?:hline|(?:top|mid|bottom)rule)$/.test(nm)) continue;
      if (e !== CLOSE_TOK) return false;
      while (i > low && this.ev[i] !== OPEN_TOK) i--;
      while (blank(this.ev[i - 1])) i--;
      return CELL_ENDS.has(this.nameOf(this.ev[i - 1]));
    }
    return false;
  }
  // (a token of the text: it ends or begins a formula, a cell)
  put(t) {
    // (\global before a length's assignment, the renderer's to do: said to it, and used up)
    if (this.prefix & 1 && isCs(t) && !NOT_YET.has(this.intern.name(t))) { this.mark({ k: "glob" }); this.prefix = 0; }
    if (DOC_NAMES && t < 0 && DOC_NAMES.token(this, t)) return;
    const g = isCs(t) || t === AT_TOK || catOf(t) === CAT.ALIGN ? this.cellOf(t) : null;
    if (g) {
      this.endMath();
      if (g.after.length && !g.again) { this.pushList(this.reopen(g).concat([t])); return; }
      this.reopen(g, true);
      const nm = this.nameOf(t);
      if (nm === "cr" || nm === "crcr") {   // (\crcr after a row's end is nothing)
        if (nm === "crcr" && this.atRowStart()) return;
        this.crEnd = true; t = this.csTok(TEXT_CELLS.test(g.env) ? "tabularnewline" : "cr");
      }
    }
    else if (this.crEnd && t !== SPACE_TOK) { this.crEnd = false; if (t === OPEN_TOK) this.emitTok(this.csTok("relax")); }   // (\cr takes no [length]: this is the cell's text)
    let math = isCs(t) ? this.mathToks.get(t) : catOf(t) === CAT.MATH ? "$" : undefined;
    if (math === "lines" || math === "rows") { let n = this.groups.length - 1; while (this.groups[n]?.kind === "math") n--; const g = this.groups[n]; if (g?.kind === "cell" || g?.named) g.lines = math === "lines"; math = undefined; }
    const delim = this.delim; if (t !== SPACE_TOK && t !== this.csTok("relax")) this.delim = null;
    if (/^(?:left|right|middle)$/.test(math)) { this.emitTok(t); if (math === "left") this.beginGroup("left"); else this.delim = math; return; }
    // (\char`$ is the character, as \char`\$)
    if (math === "$" && this.ev[this.ev.length - 1] === mkChar(CAT.OTHER, 96) && this.ev[this.ev.length - 2] === this.csTok("char")) { t = this.csTok("$"); math = undefined; }
    if (math) this.mathTok(math, t);
    this.emitTok(t);
    if (this.mathPos === -1) this.mathPos = this.ev.length;
    // (\right and its delimiter end the group \left began, \middle's begin another: what \aftergroup kept comes after it)
    if (delim && this.delim === null) { const g = this.top(); if (g?.kind === "left") { this.endGroup("left"); if (delim === "middle") this.beginGroup("left"); } }
  }
  top() { return this.groups[this.groups.length - 1]; }
  nameOf(e) { return typeof e === "number" && isCs(e) ? this.intern.name(e) : null; }   // (an event's command name, else null)
  endMath(is = inFormula) { while (is(this.top())) this.endPart(); }
  // (the last group, part of a formula, ended where the source doesn't)
  endPart() { const g = this.top(); this.endGroup(g.kind, false, g.named); }
  // (a formula is a group: from $, $$, \( or \[ to its end; a paragraph's end ends an unclosed one. As in TeX, a $ whose
  //  next token is a $ begins a display, and the $ after a display's end belongs to that end: the group ends with it)
  mathTok(k, t) {
    const pair = this.mathPos === this.ev.length || this.mathPair, ends = this.mathPair === "end";   // (the second $ of $$)
    this.mathPos = null; this.mathPair = false;
    if (k === "$" && pair) { if (ends) this.endGroup("math"); return; }
    if (k === "open" && inFormula(this.top())) return;
    while (inFormula(this.top()) && this.top().kind !== "math") this.endPart();   // (a \left without its \right)
    const top = this.top();
    if (top?.kind === "math") {
      if (k === "$" && top.display) { if (this.nextIsDollar()) { this.mathPair = "end"; return; } this.mathPos = -1; }
      // (amsmath's \] ends an environment too: what \aftergroup kept is read, and undone, in that)
      const after = k === "close" && top.ams ? top.after.splice(0) : [];
      this.endGroup("math");
      if (after.length) { this.beginGroup("semi"); this.pushList(after.concat([this.csTok("sb@endsemi")])); }
    } else if (k === "$" && this.nextIsDollar()) { this.mathPair = true; if (!this.oneLine()) { this.beginGroup("math"); this.top().display = true; } }
    else if (k === "$" || k === "open") { this.beginGroup("math"); if (t === this.csTok("[")) this.top().ams = AMSMATH.some((x) => this.getS("ld:" + x)); }
  }
  // (looked at in place, never read and put back: \verb and the like after a $ read their text from the file's line)
  nextIsDollar() {
    const is = (t) => { if (isCs(t)) { const m = this.mean(t); if (m?.type !== "char") return false; t = m.tok; } return catOf(t) === CAT.MATH; };
    let k = this.stack.length - 1; while (k >= 0 && this.stack[k].kind !== "file" && this.stack[k].i >= this.stack[k].toks.length) k--;
    const f = this.stack[k]; if (!f) return false;
    if (f.kind !== "file") return is(f.toks[f.i]);
    let L = f.line, i = f.li, pos = f.pos, skip = f.st === 2;   // (skip: after a name, spaces and the line's end are nothing)
    for (let n = 0; n < 64; ) {
      if (L === null) {
        if (pos >= f.text.length || f.endinput) return false;
        let e = f.text.indexOf("\n", pos); if (e < 0) e = f.text.length;
        L = f.text.slice(pos, e); pos = e + 1; i = 0; while (L[i] === " " || L[i] === "\t") i++;
        n++; skip = false;
      }
      if (i >= L.length) { if (!skip) return false; L = null; continue; }
      const c = L.codePointAt(i), cat = this.cat(c);
      if (cat === CAT.MATH) return true;
      if (cat === CAT.COMMENT || (cat === CAT.EOL && skip)) { L = null; continue; }
      if (cat === CAT.SPACE && skip) { i++; continue; }
      if (cat !== CAT.ESC) return false;
      let j = i + 1; while (j < L.length && this.cat(L.codePointAt(j)) === CAT.LETTER) j++;
      return is(this.csTok(L.slice(i + 1, Math.max(j, i + 2))));
    }
    return false;
  }
  // (a table's column specification keeps the names \bgroup and \egroup, for the renderer: >{\bgroup\bfseries}l<{\egroup}
  //  is a group begun in one insertion and ended in the other)
  inColumnSpec() {
    for (let k = this.groups.length - 1; k > 0 && this.groups[k].kind === "brace"; k--) {
      const g = this.groups[k], up = this.groups[k - 1], { e, i, n } = this.argsBefore(g);
      if (up.kind === "cell" && i === up.at - 1) return n === specAt(up);
      if (this.nameOf(e) === "multicolumn") return n === 1;
    }
    return false;
  }
  // (whether the group is text: a box's, \hbox to 3cm's too, or an environment's)
  boxText(g) {
    if (g.kind !== "brace") return /^(?:minipage|tab|long)/.test(g.env);
    let { e, i } = this.argsBefore(g);
    for (let k = 0; k < 24 && typeof e === "number" && !isCs(e); k++) e = this.ev[--i];
    const nm = this.nameOf(e); return BOX_COMMANDS.has(nm) || /^(?:v(?:box|top|center)|intertext|parbox|text(?!style).*)$/.test(nm);
  }
  stepChar(t) {
    const c = catOf(t);
    if (c !== CAT.BGROUP && c !== CAT.EGROUP) return super.stepChar(t);
    if (this.inColumnSpec()) return this.emit(this.csTok(c === CAT.BGROUP ? "bgroup" : "egroup"));
    if (c === CAT.EGROUP) return this.endGroup("brace", false, true);
    super.stepChar(t);
    // (in a formula it ends with the formula, unless it is, or is in, a box's text)
    const g = this.top(); if (this.boxText(g)) return; g.named = true;
    for (const x of this.groups) g.let = x.kind === "math" || (g.let && !this.boxText(x));
  }
  emitTok(t) { if (++this.nev > MAX_EVENTS) throw new BoundError("E-BOUND-OUTPUT", "events"); this.ev.push(t); super.emit(t); }
  // (a package or class loaded: its registered commands defined, each only where the document has no meaning of its own
  //  for the name; the load kept in the state ("ld:pkg:x", "ld:cls:x") for loaded())
  loadOwner(kind, name, opts = "") {
    if (this.getS("ld:" + kind + ":" + name)) return;
    this.setS("ld:" + kind + ":" + name, 1, true);
    for (const p of impliedBy(kind, name, opts)) this.loadOwner("pkg", p);
    // (and a command a class defines itself, whatever its options load (implied.mjs "cmd:", pdfLaTeX's \ifdefined): the
    //  AMS classes' \numberwithin under nomath too)
    const own = kind === "cls" && IMPLIED ? new Set((IMPLIED["cmd:" + name] || "").split(" ")) : null;
    // (defined in the group it is loaded in, as LaTeX's \newcommand and \def do: only "loaded" itself is global)
    // (named by the registration too: two packages' commands of one name are different ones to \ifx)
    PKG_CMDS.forEach((spec, i) => { for (const [cs, fn] of Object.entries(spec.commands)) if (owns(spec, kind, name) || own?.has(cs))
      if (this.unset(cs)) this.setS("m:" + cs, meaning("prim", { name: i + ":" + cs, fn, pkg: true }), false); });
  }
  // (a name a package's command may take: one without a meaning, or \relax, as \csname leaves it)
  unset(cs) { const m = this.getS("m:" + cs); return m === undefined || (m.type === "prim" && m.name === "relax"); }
  // (a package's options: those passed on to it (\PassOptionsToPackage), then its own)
  passed(name, opt) { return [...(this.getS("opt:pkg:" + name)?.data ?? []).map((o) => this.toks2str(o)), opt].filter(Boolean).join(","); }
  // (a pseudocode line's counter set, or added to, for the renderer; v: its next argument, unless given; false: not one)
  lineCounter(name, add, v) {
    if (!LINE_COUNTERS[name] || this.counterReg(name) >= 0 || !this.loaded("pkg", LINE_COUNTERS[name])) return false;
    if (!v) {
      this.pushList(this.readArgRaw().concat(this.csTok("relax")));
      // (not a number the machine reads, \numexpr or this counter's own \value: the command shown, the numbers kept)
      const t = this.nextX(); if (t !== null) this.back(t);
      if (t !== null && isCs(t) && !/^(count|chardef)$/.test(this.mean(t)?.type) && this.mean(t)?.name !== "count") return true;
      v = this.scanInt();
    }
    this.mark({ k: "ctr", name, v, add });
    return true;
  }
  // (a class or package loaded: the names of OWNED it brings, each owner once ("own:x"), so a document's \renewcommand
  //  after it stays when another package loads the same one again)
  //  (its options as LaTeX gives them: a \PassOptionsTo...'s before its own, macros in them expanded; tcolorbox and doc
  //   read the class's too, biblatex doesn't; doc loaded again, by a class and then the document, reads the new ones alone)
  loadOwned(name, own = null) {
    if (!name) return;
    const is = (re, x) => new RegExp("^(" + re + ")$").test(x), k = "own:" + name, again = name === "doc" && this.getS(k), kept = (k) => (!again && this.getS("opt:" + k)?.data) || [];
    const [, base = "", ...byOpt] = OWNERS.find((x) => is(x[0], name)) ?? [], on = new Set(again ? [] : base.split(" "));
    if (byOpt.length) for (const x of [...(name === "biblatex" ? [] : kept("cls")), ...kept("pkg:" + name), ...this.optList(own, true)]) {
      this.charge(1);
      const o = this.toks2str(x).replace(/[\s{}]/g, "");
      for (const b of byOpt) { const [re, adds] = b.split(":"); if (is(re, o)) for (let p of adds.split(" ")) p[0] !== "-" ? on.add(p) : on.delete(p = p.slice(1)) || (p[0] === "@" && this.setS("own:" + p, undefined, true)); }
    }
    for (const p of on) this.loadOwned(p);
    if (this.getS(k)) return;
    this.setS(k, 1, true);
    for (const [p, ...l] of OWNED) if (p === name) for (const x of l) { const nm = x.replace("!", ""); if (nm === x || this.getS("m:" + nm) === undefined) this.setS("m:" + nm, this.lent.get(nm), true); }
  }
  // (\let to a name of OWNED nobody defined, or to such a \let: undefined, as in LaTeX, so a later \providecommand defines
  //  it; what it stood for is kept ("lent:x") for a use of it)
  letTo(cs, t, global) {
    super.letTo(cs, t, global);
    const k = "lent:" + this.intern.name(cs), was = t !== null && isCs(t) && this.mean(t) === undefined ? this.lentName(this.intern.name(t)) : undefined;
    if (was ?? this.getS(k)) this.setS(k, was, global);
  }
  lentName(nm) { return this.getS("lent:" + nm) ?? (this.lent.has(nm) ? nm : undefined); }
  loaded(kind, name) { return !!this.getS("ld:" + kind + ":" + name); }
  exprBad(text) { this.mark({ k: "err", code: "expr", text }); }
  mark(o) { if (++this.nev > MAX_EVENTS) throw new BoundError("E-BOUND-OUTPUT", "events"); this.ev.push(o); this.reserve(32); }
  // where an item's command was read (R3.1-1 "at"): each frame's read point, bottom up, the main file's relative to H
  // (so an edit above doesn't move it)
  placeOf() {
    const H = this.srcSeen.get(this.mainPath) ?? -1;
    return this.stack.map((f) => f.kind === "file" ? (f.line === null ? f.pos : f.lineStart + f.li) - (f.path === this.mainPath ? H : 0) : f.i).join();
  }
  // an item's marker: a source-born one gets its id (H, k): H the main file's source high-water mark, k the source items
  // marked since H last rose (kept as state, "sb:ak", so checkpoints carry it); a result-born one (rt: the taint, set
  // only by the results pass, engine/pythontex.mjs) none, tn.
  // (then, in the results pass, its saved result read back, if it has one for this very item)
  item(o, ap) {
    if (this.rt) o.tn = 1;
    else {
      const H = this.srcSeen.get(this.mainPath) ?? -1, k = H === this.akH ? this.getS("sb:ak") ?? 0 : 0;
      this.akH = H; this.setS("sb:ak", k + 1, true);
      o.h = H; o.kk = k; o.ap = ap; o.ep = POS_EPOCH;
    }
    this.mark(o);
    PY?.call(this, o, ap);
  }
  // (TeX's ^^ notation, as TeX reads it: wherever the tokenizer reads a character, a superscript character twice and
  //  then a character (or two lowercase hex digits) is that one character, written back into the line, so it is read
  //  again (^^5e^M is ^^M is a return) and can be a backslash, a letter of a name or the symbol after a backslash
  //  (\^^M is the control symbol \<return>, as a backslash ending a line is). The core reads it only where a token
  //  starts and not in names; this is the core's readTok with it everywhere. Only what the tokenizer reads is decoded:
  //  a verbatim's raw text keeps ^^ as written, as TeX's does)
  caret(f, i) {
    let L = f.line;
    for (;;) {
      const s = L.codePointAt(i);
      if (s === undefined || this.cat(s) !== CAT.SUP || L.codePointAt(i + 1) !== s || i + 2 >= L.length) return;
      const h = L.slice(i + 2, i + 4), hex = /^[0-9a-f]{2}$/.test(h), x = L.charCodeAt(i + 2);
      if (!hex && x >= 128) return;
      const c = hex ? parseInt(h, 16) : x < 64 ? x + 64 : x - 64;
      L = f.line = L.slice(0, i) + String.fromCharCode(c) + L.slice(i + (hex ? 4 : 3));
    }
  }
  readTok(f) {
    for (;;) {
      if (f.line === null || f.li >= f.line.length) { if (!this.loadLine(f)) return null; }
      this.caret(f, f.li);
      const L = f.line;
      const tstart = f.li;
      const c = L.codePointAt(f.li), clen = c > 0xffff ? 2 : 1;
      const cat = this.cat(c);
      switch (cat) {
        case CAT.ESC: {
          const j = f.li + clen;
          if (j >= L.length) { f.li = j; this.charge(1); this.countSrc(f, tstart); return this.intern.tok(""); }
          this.caret(f, j);
          const M = f.line, c2 = M.codePointAt(j);
          if (this.cat(c2) === CAT.LETTER) {
            let k = j;
            while (k < f.line.length) { this.caret(f, k); const ck = f.line.codePointAt(k); if (ck === undefined || this.cat(ck) !== CAT.LETTER) break; k += ck > 0xffff ? 2 : 1; }
            const name = f.line.slice(j, k); f.li = k; f.st = 2;    // state S
            this.charge(1); this.countSrc(f, tstart); return this.csTok(name);
          }
          const w = c2 > 0xffff ? 2 : 1;
          f.li = j + w; f.st = this.cat(c2) === CAT.SPACE ? 2 : 1;
          this.charge(1); this.countSrc(f, tstart); return this.csTok(String.fromCodePoint(c2));
        }
        case CAT.EOL: {
          const st = f.st; f.li = L.length;
          if (st === 0) { this.charge(1); this.countSrc(f, tstart); return this.csTok("par"); }
          if (st === 1) { this.charge(1); this.countSrc(f, tstart); return SPACE_TOK; }
          continue;
        }
        case CAT.IGN: f.li += clen; continue;
        case CAT.SPACE: f.li += clen; if (f.st === 1) { f.st = 2; this.charge(1); this.countSrc(f, tstart); return SPACE_TOK; } continue;
        case CAT.COMMENT: f.li = L.length; f.st = 2; f.line = null; continue;  // the endline char is discarded too
        case CAT.INVALID: f.li += clen; this.d("E-INVALID-CHAR"); continue;
        case CAT.ACTIVE: f.li += clen; f.st = 1; this.charge(1); this.countSrc(f, tstart); return this.csTok("\u0001" + String.fromCodePoint(c));
        default: f.li += clen; f.st = 1; this.charge(1); this.countSrc(f, tstart); return mkChar(cat, c);
      }
    }
  }
  // (a counter as LaTeX prints it, \the<counter>, read through: other \the's in it, \arabic, \alph, \Alph, \roman,
  //  \Roman of counters, each a mark with its value that the renderer's formats print (labelFill); anything else: its
  //  arabic value. \thesection.\arabic{exercise} is 1.1)
  resetByRenderer(name) {
    for (const p of RENDER_OWNED) if (!SECTIONS.has(p) && (this.getS("cl:" + p)?.data ?? []).includes(name)) return true;
    return false;
  }
  defThe(c, body) { this.setS("m:the" + c, meaning("macro", { pre: [], delims: [], body: this.tokenizeString(body), long: false, prot: false }), true); }
  setDepth(d) { this.pushList(this.tokenizeString("\\setcounter{secnumdepth}{" + d + "}")); }
  noArgs(d) { return (d.type === "macro" && !d.delims.length) || (d.type === "lmacro" && d.n === 0); }
  theText(name) {
    const val = (c) => { const r = this.counterReg(c); return r >= 0 ? this.regGet(r) : 0; };
    let t = "\\the" + name + " ";
    for (let k = 0; k < 8 && /\\the[A-Za-z@]/.test(t); k++) t = t.replace(/\\the([A-Za-z@]+) ?/g, (m, c) => { const d = this.getS("m:the" + c); return d && this.noArgs(d) ? this.toks2str(d.body) : m; });
    // (a counter the renderer numbers itself, an item's, a figure's: its name, the renderer's value filled in)
    t = t.replace(/\\(arabic|roman|Roman|alph|Alph) ?\{([^{}]*)\}/g, (m, f, c) => "\u0001" + f + ":" + (RENDER_OWNED.has(c.trim()) && !SECTIONS.has(c.trim()) ? "@" + c.trim() : val(c.trim())) + "\u0002").trim();
    return /[\\{}]/.test(t) ? String(val(name)) : t;
  }
  // (the document's own format for a heading's or an item's number, or an item's label (\renewcommand\thesection
  //  {\Roman{section}}, \labelenumi{(\alph{enumi})}): its text passed to the renderer, which numbers headings and items
  //  and fills it in, in reading order, so a definition in a group ends with it; only when the definition changed
  //  (\providecommand of one that exists doesn't); a format with arguments is passed as none, LaTeX's own then)
  markFormat(name, before) {
    if (!FORMAT_NAMES.test(name)) return;
    const d = this.getS("m:" + name); if (d === before) return;
    this.markFmt(name, d);
  }
  // (the class's own meaning, from \documentclass, given back: LaTeX's default for the level, not the machine's text for
  //  it (\theenumii is \alph in LaTeX); \let\thefootnote\relax: that command, the text)
  markFmt(name, d) {
    const base = this.getS("fmtbase:" + name), isBase = base !== undefined && (d === base || (d === undefined && base.type === "data"));
    const plain = d && this.noArgs(d);
    this.mark({ k: "fmt", name, tpl: isBase ? null : plain ? this.toks2str(d.body) : d?.type === "prim" && name.endsWith("footnote") ? "\\" + d.name + " " : null });
  }
  charge(n) { super.charge(n); if (this.sincePoll === 0 && Date.now() > this.deadline) throw new BoundError("E-BOUND-TIME"); }
  beginGroup(kind) { super.beginGroup(kind); if (kind === "brace") { this.top().at = this.ev.length; this.mark({ k: "o" }); } }
  // (a } or \egroup too many, which TeX goes on without: no brace is open, or the last group is \begingroup's. In a
  //  command's argument the } is that argument's end, whatever was left open in it)
  extraBrace(byName) {
    const past = (g) => (byName ? isMath : inFormula)(g);
    let n = this.groups.length - 1, open = false; while (past(this.groups[n])) open = this.groups[n--].named || open;
    if (this.groups[n]?.kind === "brace") return false;
    if (open) { this.endGroup("brace", false, true); return true; }   // (a } that can only be the \bgroup's)
    // (the braces open so far, counted on from where the last call stopped)
    let b = this.openBraces; if (b?.ev !== this.ev || b.i > this.ev.length) b = this.openBraces = { ev: this.ev, i: 0, d: 0 };
    for (; b.i < this.ev.length; b.i++) { const k = this.ev[b.i]?.k; if (k === "o") b.d++; else if (k === "c") b.d--; }
    let extra = b.d <= 0;
    if (!extra && this.groups[n]?.kind === "semi") {
      while (n >= 0 && this.groups[n].kind !== "brace") n--;
      const e = this.ev[this.groups[n]?.at - 1]; extra = n >= 0 && this.nameOf(e) === null && e?.k !== "c" && e !== CLOSE_TOK;
    }
    if (extra) this.d("E-EXTRA-ENDGROUP");
    return extra;
  }
  // (a conditional in the document's body on a name the preview gives no meaning to (\ifdefined\item, \ifx\pdfoutput
  //  \undefined): LaTeX may take the other branch. Inside it, no \end is compared; at its \fi, if the branch taken left
  //  the environments open other than it found them, or the branch skipped has \begin's and \end's that don't pair, no
  //  \end is compared from there on. One that leaves them as they were (\ifdefined\showsolutions Answer.\fi, or a whole
  //  environment in a branch) changes nothing after it (#19368's review). unsureAt: the depth of the outermost such
  //  conditional while it is open; unsureEnv, the environments open at its start; unsureSkip, the skipped \begin's less
  //  \end's)
  envDepth() { let n = 0; for (const g of this.groups) if (g.kind === "env") n++; return n; }
  condUnsure() { if (this.inBody && this.unsureAt === undefined) { this.unsureAt = this.conds.length; this.unsureEnv = this.envDepth(); this.unsureSkip = 0; } }
  condPopped() {
    if (this.unsureAt === undefined || this.conds.length > this.unsureAt) return;
    if (this.envDepth() !== this.unsureEnv || this.unsureSkip !== 0) this.envUnsure();
    this.unsureAt = undefined;
  }
  inUnsure() { return this.unsureAt !== undefined && this.conds.length > this.unsureAt; }
  envUnsure() { if (!this.getS("sb:envoff")) this.setS("sb:envoff", 1, true); }
  skipSaw(t) { if (this.inUnsure()) { const n = this.intern.name(t); if (n === "begin") this.unsureSkip++; else if (n === "end") this.unsureSkip--; } }
  // (an environment's group closed by a brace, or a brace group by an \end: the preview's groups no longer follow
  //  LaTeX's (a verbatim argument it reads as code, \jverb{\begin{frame}}; beamer's \only<1>{\begin{x}}), so from here
  //  on an \end is not compared with the open environment (#19368): kept in the state, so a checkpoint carries it)
  // (a group's end, braces, \begingroup's or an environment's: the formats it changed (markFormat) back to what they were
  //  before it, marked for the renderer, null being LaTeX's own. A formula not closed ends with the group around it)
  endGroup(kind, row = false, byName = false) {   // (row: a \substack's row, not its braces; byName: \egroup, not })
    if (kind === "brace" && !row && this.inBody && this.extraBrace(byName)) return;
    if (kind !== "math" && kind !== "left") while ((byName ? isMath : kind === "brace" ? inFormula : isOpen)(this.top()) && !row) this.endPart();
    // (the last row of a \shortstack: what \aftergroup kept is read in it)
    const g = this.top();
    if (kind === "brace" && !row && g?.after.length && !g.again && this.argOwner(g, CELL_COMMANDS)) { this.pushList(this.reopen(g).concat([mkChar(CAT.EGROUP, 125)])); return; }
    const changed = this.top()?.saved.size > 0;
    const before = changed && FORMAT_LIST.map((n) => this.getS("m:" + n));
    if (kind === "brace" && !row) this.mark({ k: "c" });
    if (g && g.kind !== kind && (kind === "env" || g.kind === "env") && !this.getS("sb:envoff")) this.setS("sb:envoff", 1, true);
    super.endGroup(kind);
    if (!changed) return;
    // (the format macros' own meanings compared, so whatever TeX keeps or restores at the group's end (a local
    //  \renewcommand undone, a \global\let kept) the renderer's format follows)
    FORMAT_LIST.forEach((n, i) => {
      const d = this.getS("m:" + n); if (d !== before[i]) this.markFmt(n, d);
    });
  }
  finishUnit(nextIndex) {
    super.finishUnit(nextIndex);
    this.units[this.units.length - 1].ev = this.ev;
    this.ev = [];
  }
  // (the marked-line frontier, restored: it is always the start of the line holding the main file's source high-water
  //  mark (the core's srcSeen, restored and shifted with the checkpoint): every counted main token marks its line
  //  unless a line at or after it is marked, so the highest line marked is that of the highest offset counted. Not the
  //  outer reader's place: after the main file read itself, that is behind lines already marked (the correctness review POS-A4-1))
  restore(ck, files, delta = 0) {
    super.restore(ck, files, delta); this.unsureAt = undefined; this.ev = []; this.nev = 0; this.deadline = Date.now() + TIME_LIMIT_MS; this.fposF = null;
    this.akH = this.srcSeen.get(this.mainPath); this.rt = 0; this.dd = 0;
    const seen = this.srcSeen.get(this.mainPath), text = files.get(this.mainPath);
    this.posFrontier = seen === undefined || typeof text !== "string" ? -1 : seen <= 0 ? 0 : text.lastIndexOf("\n", seen - 1) + 1;
  }
  // (the core's count of a source token, then: the first token of a main-file line past the marked frontier marks
  //  that line's offset, once: the frontier only moves forward, so a line read again (a reread of the file, the rest
  //  of a half-read line) is never marked twice)
  countSrc(f, i) {
    super.countSrc(f, i);
    if (f.path !== this.mainPath) { this.fileLine(f); return; }
    // (back in the main file after an \input: what follows is the main file's again)
    if (this.fposF) { this.fposF = null; this.mark({ k: "fpos", file: null }); }
    const ls = f.lineStart ?? 0;
    if (ls > this.posFrontier) { this.posFrontier = ls; this.mark({ k: "pos", at: ls, ep: POS_EPOCH }); }
  }
  // (a line of an \input or \include file, first read: {k:"fpos", file, line} marks it, so latex check names the file and
  //  its line for a problem found there, not the main file's \input line; once per line, the line found by its offset in
  //  the file's own line index, made once per file)
  fileLine(f) {
    if (f.kind !== "file" || typeof f.text !== "string" || !this.files.has(f.path)) return;
    const ls = f.lineStart ?? 0;
    if (f === this.fposF && ls === this.fposLs) return;
    this.fposF = f; this.fposLs = ls;
    let idx = (this.nlIdx ??= new Map()).get(f.path);
    if (!idx || idx.text !== f.text) {
      const at = []; for (let k = f.text.indexOf("\n"); k !== -1; k = f.text.indexOf("\n", k + 1)) at.push(k);
      idx = { text: f.text, at }; this.nlIdx.set(f.path, idx);
    }
    let lo = 0, hi = idx.at.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (idx.at[mid] < ls) lo = mid + 1; else hi = mid; }
    this.mark({ k: "fpos", file: f.path, line: lo + 1 });
  }
  doInput(name) {
    name = String(name).trim();
    this.mark({ k: "inref", name });
    let r;
    if (INPUT_RESOLVE) r = INPUT_RESOLVE(name);
    else { const k = [this.mainDir + name + ".tex", this.mainDir + name].find((c) => this.files.has(c)); r = k ? { key: k } : { why: "not found" }; }
    const miss = (why) => this.mark({ k: "err", code: "input", name, text: why });
    if (!r || !r.key) return miss(r?.why || "not found");
    if (!this.files.has(r.key)) return miss(r.why || "not read yet");
    const open = this.stack.filter((f) => f.kind === "file");
    // (a file may \input itself, guarded by a conditional, as TeX allows; one that never stops is a cycle, stopped here)
    if (open.length > INPUT_NEST) return miss(open.some((f) => f.path === r.key) ? "an \\input cycle: stopped " + INPUT_NEST + " deep" : "nested more than " + INPUT_NEST + " deep");
    this.openFile(r.key);
  }
  // (a \usepackage line's package at its turn: its \url or \href (url, hyperref), then its registered commands)
  //  (a \url or \href an earlier package file gave, \providecommand's fallback, is replaced, as the later package's own
  //  definition replaces it in TeX; the document's own, outside any package file, is kept)
  //  (a package already loaded, by an earlier line, a package's \RequirePackage or another package's own loads, is
  //  nothing again, as LaTeX's \usepackage of a loaded package)
  //  (the names of OWNED too; not for one whose own file was read here, which loads what it loads itself)
  ownPkg(st) { if (!st.key) this.loadOwned(st.name, st.own); if (this.getS("ld:pkg:" + st.name) || this.getS("ldu:pkg:" + st.name)) return; if (st.name === "url") this.setS("sb:urlopt", st.opt, true); if (st.url) this.defineUrl(st.url, this.styUrl); this.urlLoads(URL_PACKAGES, st.name); this.loadOwner("pkg", st.name); DOC_NAMES?.pkg(this, st.name, st.opt); }
  // (a \usepackage's or \PassOptionsToPackage's names (or its options), a macro among them, \usepackage{\mypkg}, as what it stands for)
  pkgNames(a = this.shortArg()) {
    if (a.some(isCs)) { this.pushList([mkChar(CAT.BGROUP, 123), ...a, mkChar(CAT.EGROUP, 125)]); a = this.readGroupExpanded(); }
    return this.toks2str(a).trim();
  }
  nextPkg() {
    const fr = this.pkgFrames?.at(-1);
    if (!fr) return;
    const read = (this.styRead ??= new Set());
    while (fr.steps.length) {
      const st = fr.steps[0], k = st.key;
      if (k && !st.opened && !read.has(k)) {
        st.opened = true;
        if (this.stack.filter((f) => f.kind === "file").length > INPUT_NEST) this.mark({ k: "err", code: "input", name: k.split("/").pop(), text: "nested more than " + INPUT_NEST + " deep" });
        else { read.add(k); st.urlBefore = BOTH.map((nm) => this.getS("m:" + nm)); this.pushList([this.csTok("sb@nextpkg")]); this.openFile(k); return; }
      }
      // (its file read: its \AtEndOfPackage code, once; what that code adds with \AtEndOfPackage isn't run, as in LaTeX)
      if (st.atEnd) { const l = st.atEnd; st.atEnd = null; this.pushList(l.concat([this.csTok("sb@nextpkg")])); return; }
      // (its file read (or none): its registered commands now)
      // (a \url or \href its file defined: the package's, for a later package to replace)
      if (st.urlBefore) BOTH.forEach((nm, i) => { if (this.getS("m:" + nm) !== st.urlBefore[i]) (this.styUrl ??= new Set()).add(nm); });
      fr.steps.shift(); this.ownPkg(st);
    }
    this.pkgFrames.pop();
    this.setS("cat:64", fr.cat, false);
  }
  // (a counter's name given as an argument, by macros without arguments too: \numberwithin{equation}{\parent}; a few
  //  steps, so one that names itself ends)
  expName(raw) {
    let t = this.toks2str(raw);
    for (let k = 0; k < 8 && t.length < 999 && t.includes("\\"); k++) t = t.replace(/\\([A-Za-z@]+) ?/g, (m, c) => { const d = this.getS("m:" + c); return d && this.noArgs(d) && d.body.length < 99 ? this.toks2str(d.body) : m; });
    return t.trim();
  }
  // (a token list expanded, as \edef does)
  expanded(l) { if (!l.some(isCs)) return l; this.pushList([mkChar(CAT.BGROUP, 123)].concat(l, [mkChar(CAT.EGROUP, 125)])); return this.readGroupExpanded(); }
  // (an option list's options, each its tokens, as LaTeX reads them: the spaces typed between dropped, a group after one,
  //  or alone between two, without its braces; only then macros expanded, so a space from a macro stays. In an optional
  //  argument that is one group, the group's inside)
  optList(l, bracket = false) {
    if (!l) return [];
    const out = [], todo = [...(bracket ? strip(l) : l)].reverse();
    this.charge(todo.length);
    let part = [], sp = false;
    const flush = () => { for (const x of strip(part)) out.push(x); part = []; };
    while (todo.length) {
      const t = todo.pop();
      if (t === SPACE_TOK) { flush(); sp = true; continue; }
      if (!isB(t)) part.push(t);
      else {
        const g = [t]; for (let d = 1; d && todo.length;) { const x = todo.pop(); g.push(x); if (isB(x)) d++; else if (isE(x)) d--; }
        if (sp) { this.charge(g.length); for (let k = g.length - 2; k > 0; k--) todo.push(g[k]); } else for (const x of g) part.push(x);
      }
      sp = false;
    }
    flush();
    return commaParts(this.expanded(out)).filter((o) => o.length);
  }
  // push "{s}" back as an argument, for a core primitive that reads it again
  pushArg(s) {
    const toks = [mkChar(CAT.BGROUP, 123)].concat(this.str2toks(s), [mkChar(CAT.EGROUP, 125)]);
    this.pushList(toks);
  }

  // ---- half-typed arguments (William, Oct 29: "\begin{" typed in the middle of a document blanked everything after
  // it). Inside a primitive that LaTeX's kernel defines without \long (\begin, \end, \label, \ref, \cite, the counter
  // and package commands, section titles, ...), a \par (a blank line) or the end of the input inside a name, an
  // argument or an optional [...] is TeX's "Runaway argument? ... Paragraph ended before \x was complete": the
  // reader puts the \par back and throws RunawayArg; every primitive is wrapped (prim/xprim below), and the innermost
  // one drops the whole command before any effect (as TeX drops the call), with a "not finished" note, and the rest of
  // the document goes on from the \par. For a \long argument (ARG_MODES, per argument: a caption's or footnote's
  // text, \thanks, a \newcommand default or body), in a \newcommand macro's call, and outside any primitive, the
  // core's own readers run, which read on to the closing brace or bracket.
  prim(name, fn) { super.prim(name, guardRunaway(name, fn)); }
  xprim(name, fn, cond = false) { super.xprim(name, guardRunaway(name, fn), cond); }
  // (a \newcommand macro's optional argument is \long in the kernel, even read inside a short primitive's expansion)
  callLMacro(cs, m) { (this.argFrames ??= []).push({ modes: null, i: 0, long: true }); try { return super.callLMacro(cs, m); } finally { this.argFrames.pop(); } }
  // (the mode of the argument about to be read, taken once per read: long outside any primitive or in a macro call)
  nextLong() {
    const s = this.argFrames; if (!s || s.length === 0) return true;
    const f = s[s.length - 1]; if (f.long) return true;
    return f.modes ? (f.modes[f.i++] ?? false) : false;
  }
  readShortGroup(open) {    // after "{": to the matching "}"; a \par or the end of the input throws RunawayArg
    const out = []; let depth = 1;
    for (;;) {
      const t = this.nextRaw();
      if (t === null) { this.d("E-RUNAWAY"); throw new RunawayArg(open + this.toks2str(out)); }
      if (isCs(t) && this.intern.name(t) === "par") { this.d("E-RUNAWAY-PAR"); this.back(t); throw new RunawayArg(open + this.toks2str(out)); }
      if (!isCs(t)) { const c = catOf(t); if (c === CAT.BGROUP) depth++; else if (c === CAT.EGROUP && --depth === 0) return out; }
      out.push(t); this.charge(1);
      if (out.length > this.limits.tokenList) throw new BoundError("E-BOUND-TOKENS");
    }
  }
  readArgShortRaw() { return this.nextLong() ? this.readArgRaw() : this.shortArg(); }
  // (a number being read, \ifnum's or \number's: \z@ there is 0 alone, its unit marker only where a dimension is
  //  read, the renderer's)
  scanInt() { this.inNum = (this.inNum ?? 0) + 1; try { return super.scanInt(); } finally { this.inNum--; } }
  readArgString() { return this.nextLong() ? super.readArgString() : this.toks2str(this.shortArg()).trim(); }
  csArg() {                 // \x or {\x}: the braces read short for a short argument (\newcommand{\x then a blank line)
    if (this.nextLong()) return super.csArg();
    let t = this.skipSpacesRaw();
    if (t !== null && !isCs(t) && catOf(t) === CAT.BGROUP) { const g = this.readShortGroup("{"); t = g.find(isCs) ?? null; }
    if (t === null || !isCs(t)) { this.d("E-MISSING-CS"); return null; }
    return t;
  }
  shortArg() {              // an undelimited argument, short: a brace group by readShortGroup
    const t = this.skipSpacesRaw();
    if (t === null) return [];
    if (!isCs(t) && catOf(t) === CAT.BGROUP) return this.readShortGroup("{");
    return [t];
  }
  readOptRaw() {            // [ ... ] if present (else null): short for a short argument, else the core's
    if (this.nextLong()) return super.readOptRaw();
    return this.shortOpt(91, 93);
  }
  shortOpt(open, close) {
    const t = this.skipSpacesRaw();
    if (t === null) return null;
    if (t !== mkChar(CAT.OTHER, open)) { this.back(t); return null; }
    const out = []; let depth = 0;
    for (;;) {
      const u = this.nextRaw();
      if (u === null) { this.d("E-RUNAWAY"); throw new RunawayArg(String.fromCharCode(open) + this.toks2str(out)); }
      if (isCs(u) && this.intern.name(u) === "par") { this.d("E-RUNAWAY-PAR"); this.back(u); throw new RunawayArg(String.fromCharCode(open) + this.toks2str(out)); }
      if (!isCs(u)) { const c = catOf(u); if (c === CAT.BGROUP) depth++; else if (c === CAT.EGROUP) depth--; }
      if (depth === 0 && u === mkChar(CAT.OTHER, close)) return out;
      out.push(u); this.charge(1);
      if (out.length > this.limits.tokenList) throw new BoundError("E-BOUND-TOKENS");
    }
  }

  // verbatim text: the core skips it; here it is captured (bounded) first, then the core's own skip runs
  // (the demo's own skip: like the core's, but "\end{env}" may have spaces or a line break before its brace, as
  //  LaTeX.js's showcase writes it; the text in between is captured, bounded)
  skipVerbatim(env, ap = "") {
    const f = this.stack[this.stack.length - 1];
    // (a code environment's text is an item, in expansion order: render.mjs numbers them the same)
    const put = (o) => (isCodeEnv(env) ? this.item(o, ap) : this.mark(o));
    if (!f || f.kind !== "file") { this.d("E-VERBATIM-IN-ARG"); put({ k: "verbenv", env, text: "", inarg: true }); return; }
    const esc = env.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const restStart = f.line === null ? f.pos : f.lineStart + f.li;   // absolute offset of the rest of the current line
    // (LaTeX ends it only at "\end{env}" exactly: "\end {verbatim}" inside is text (#19368's review); the spaced form
    //  only when no exact one follows)
    let m = null;
    for (const re of [new RegExp("\\\\end\\{" + esc + "\\}", "g"), new RegExp("\\\\end\\s*\\{" + esc + "\\}", "g")]) { re.lastIndex = restStart; m = re.exec(f.text); if (m) break; }
    let text;
    let unterminated = false, truncated = false;
    if (!m) { this.d("E-UNTERMINATED-VERBATIM"); text = f.text.slice(restStart); f.pos = f.text.length; f.line = null; unterminated = true; }
    else {
      text = f.text.slice(restStart, m.index);
      const endAt = m.index + m[0].length;
      this.charge(Math.ceil((endAt - restStart) / 64));
      const ls = f.text.lastIndexOf("\n", endAt - 1) + 1;
      f.pos = ls; this.loadLine(f); f.li = endAt - ls; f.st = 1;
    }
    text = text.replace(/^\r?\n/, "").replace(/\r?\n$/, "");
    if (text.length > MAX_VERB) { text = text.slice(0, MAX_VERB); truncated = true; }
    // (SageTeX S1, plan r4 section 4: a code block's capture fails closed, so the marker says whether it is whole)
    const o = { k: "verbenv", env, text };
    if (unterminated) o.unterminated = true;
    if (truncated) o.truncated = true;
    put(o);
  }

  // SageTeX S1 (plan r4 section 3): the argument of \sage / \sageplot as raw tokens, under the S1 inline subset.
  // -> { code } or { err, name? }. Character tokens of any category and balanced braces are allowed; a control
  // sequence or an active character, a blank line (a \par token: the argument ran on, as "a % b}" does), the end of
  // the input, an empty argument, or more than SAGE_MAX_CODE characters is rejected. The whole argument is consumed
  // either way, so the rest of the document reads as TeX would read it.
  // Read straight from a file (the usual case), the code is the argument's own source text, exactly as written between
  // its braces, its line ends joined as TeX joins them (one space): so a backslash, a ~ or a run of spaces inside it
  // (a Python string's '$\sin(x^2)$', '\n') is Sage's to read, never TeX's. The tokens above still decide where the
  // argument ends, as TeX reads it; where the text and the tokens could differ (a % comment, ^^ notation, an argument
  // that came from a macro), the subset's rules above apply instead.
  readSageArg() {
    const t0 = this.skipSpacesRaw();
    if (t0 === null) return { err: "unbalanced" };
    if (isCs(t0) || catOf(t0) !== CAT.BGROUP) { this.back(t0); return { err: "nobrace" }; }
    // (the file the brace came from: under it, a list already read to its end, as \sageplot's look past its options
    //  leaves one, holds nothing more)
    let k = this.stack.length - 1;
    while (k >= 0 && this.stack[k].kind !== "file" && this.stack[k].i >= this.stack[k].toks.length) k--;
    const f = this.stack[k];
    const fromFile = !!f && f.kind === "file" && f.line !== null;
    const start = fromFile ? f.lineStart + f.li : -1;
    let same = fromFile && f.text[start - 1] === "{";
    let depth = 1, s = "", bytes = 0, err = null, name = null, n = 0;
    for (;;) {
      const t = this.nextRaw();
      if (same && this.stack[this.stack.length - 1] !== f) same = false;
      if (t === null) return { err: "unbalanced" };
      this.charge(1);
      if (++n > this.limits.tokenList) throw new BoundError("E-BOUND-TOKENS");
      if (isCs(t)) {
        const nm = this.intern.name(t);
        if (nm === "par") { this.back(t); return { err: "par" }; }
        if (err === null) { err = nm.startsWith("\u0001") ? "active" : "cs"; name = nm.startsWith("\u0001") ? nm.slice(1) : nm; }
        continue;
      }
      const c = catOf(t);
      if (c === CAT.BGROUP) depth++;
      else if (c === CAT.EGROUP && --depth === 0) break;
      if (c === PMARK) continue;
      // (the cap is UTF-8 bytes, as everywhere; past it, nothing more is kept, and the item is refused below)
      const cp = c === CAT.SPACE ? 32 : codeOf(t);
      bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
      if (bytes <= SAGE_MAX_CODE) s += String.fromCodePoint(cp);
    }
    // (the closing brace read from the same file, right before where its reader now is: the text between the braces)
    const end = same && this.stack[this.stack.length - 1] === f && f.line !== null ? f.lineStart + f.li - 1 : -1;
    if (end >= 0 && end >= start && f.text[end] === "}") {
      const raw = f.text.slice(start, end);
      let plain = !raw.includes("^^");
      for (let i = 0; plain && i < raw.length; i++) if (this.cat(raw.codePointAt(i)) === CAT.COMMENT) plain = false;
      if (plain) {
        const code = raw.replace(/[ \t]*\r?\n[ \t]*/g, " ");
        if (utf8len(code) > SAGE_MAX_CODE) return { err: "toolong" };
        if (code.trim() === "") return { err: "empty" };
        return { code };
      }
    }
    if (err !== null) return { err, name };
    if (bytes > SAGE_MAX_CODE) return { err: "toolong" };
    if (s.trim() === "") return { err: "empty" };
    return { code: s };
  }

  installDemoPrimitives() {
    const P = this;
    this.newCounter("mpfootnote", null);
    // (\<return> and \<tab>, \^^M and \^^I: control spaces, as plain TeX and LaTeX define them, so \ifdefined and \let see them)
    for (const c of ["\r", "\t"]) this.defineMacro(c, meaning("macro", { pre: [], delims: [], body: [this.csTok(" ")], long: false, prot: false }), true);
    const core = (nm) => this.A.get("m:" + nm).fn;
    const coreBegin = core("begin"), coreEnd = core("end"), coreClass = core("documentclass"), coreLabel = core("label"), coreUse = core("usepackage");
    const isVerb = (env) => VERBATIM.has(env);
    // \begin / \end: the core's behaviour, plus markers (the name is read here, then pushed back for the core)
    P.prim("begin", function (t) {
      // (the name as written, spaces kept: LaTeX's \@currenvir, which an \end is compared with)
      const ap = this.placeOf(), raw = this.toks2str(this.readArgShortRaw()), env = raw.trim();
      if (DOC_NAMES?.env(this, env, t)) return;
      // verbatim: exactly the core's branch (its reader must be the file on top of the stack, not a pushed list)
      if (isVerb(env) && !(MAGMA_ENVS.has(env) && this.getS("m:" + env) !== undefined)) { this.charge(env.length); this.skipVerbatim(env, ap); return; }
      if (env === "document") {
        this.mark({ k: "doc" }); this.shortVerbAtBegin(this.getS("sb:cls"));
        // (Magma's names the document took over: said once each, by check and the editor)
        if (this.getS("m:magma") !== ourMagma) this.mark({ k: "own", name: "magma" });
        for (const e of MAGMA_ENVS) if (this.getS("m:" + e) !== undefined) this.mark({ k: "own", name: e });
      }
      if (NOT_IN_MATH.test(env)) this.endMath();
      if (env !== "document") { const ns = env === "thebibliography" && natNow(this); this.mark({ k: "be", env, user: this.getS("m:" + env) !== undefined, ...(ns ? { ns } : {}) }); }
      this.pushArg(env);
      coreBegin.call(this, t);
      // (TikZ's own \path in its pictures, not url's)
      if (/^(tikzpicture|circuitikz)$/.test(env)) this.setS("m:path", undefined);
      // (a minipage numbers its own notes from 1, by mpfootnote, set globally: the one around it goes on from the last)
      if (env === "minipage") { this.setS("sb:mpfn", "mpfootnote"); this.regSet(this.counterReg("mpfootnote"), 0, true); }
      // (its name as written, and where it began, for an \end that doesn't match it: the main file's line, read now, as a
      //  marker in the events, so a run that reuses them moves it with the text, as the "pos" markers (pipeline.mjs); in
      //  an \input file, none)
      if (env !== "document") {
        let f; for (let i = this.stack.length - 1; i >= 0 && !f; i--) if (this.stack[i].kind === "file") f = this.stack[i];
        const g = this.groups[this.groups.length - 1];
        if (g?.env === env) { g.raw = raw; if (f?.path === this.mainPath) { g.bm = { k: "bpos", at: f.line === null ? f.pos : f.lineStart ?? 0, ep: POS_EPOCH }; this.mark(g.bm); } }
      }
      if (CELL_ENVS.test(env) && this.getS("m:" + env) === undefined) { this.beginGroup("cell"); const g = this.top(); g.at = this.ev.length; g.env = env; }
      if (env === "document") { this.setS("sb:indoc", 1, true); if (this.getS("sb:natbib")) natLab(this); for (const p of ["hyperref", "Cref"]) if (this.getS("own:@" + p)) this.loadOwned(p); for (const k of ["m:sb@bdlate", "m:sb@bdhook"]) { const h = this.getS(k); if (h) this.pushList(h.body); }
        // (beamer's \titlepage prints the date too; elsewhere the name is only an environment's)
        if (this.getS("sb:cls") === "beamer" && this.getS("m:titlepage") === undefined) this.letTo(this.csTok("titlepage"), this.csTok("sb@titlepage"), true); }
      DOC_NAMES?.begun(this, env);
    });
    // (\today, as LaTeX's: from \month, \day and \year; in the language in force, babel's)
    P.xprim("today", function () { const [y, m, d] = ["year", "month", "day"].map((n) => this.regGet(n)); const ok = m > 0 && m < 13; this.pushList(this.str2toks((ok && DOC_NAMES?.today(this, new Date(y, m - 1, d))) || (ok ? new Date(0, m, 0).toLocaleString("en-US", { month: "long" }) : "") + " " + d + ", " + y)); });
    for (const nm of ["title", "date"]) P.prim("sb@put@" + nm, function () { this.put(this.csTok(nm)); });
    for (const [nm, cs] of [["maketitle", "maketitle"], ["sb@titlepage", "titlepage"]]) {
      // (and the footnotes start again after it, as the renderer's (titleMark): not in the classes whose title's notes are
      //  counted with the text's, nor where a second \\maketitle does nothing)
      P.prim("sb@now@" + cs, function () { this.emit(this.csTok(cs)); const c = this.getS("sb:cls"); if (!TITLE_COUNTS.test(c) && (this.getS("sb:titled") < 2 || !TITLE_ONCE.test(c) || this.getS("ld:pkg:titling"))) this.regSet(this.counterReg("footnote"), 0, true); });
      // (LaTeX's \maketitle prints its title once; one in the preamble is an argument of a command that isn't run, a \patchcmd's)
      P.prim(nm, function () { if (!this.getS("sb:indoc")) { this.put(this.csTok(cs)); return; } const again = this.getS("sb:titled") && this.getS("sb:cls") !== "beamer"; this.setS("sb:titled", (this.getS("sb:titled") ?? 0) + 1, true); this.pushList([...(again ? [] : this.titleLate()), this.csTok("sb@now@" + cs)]); });
    }
    for (const n of Object.keys(DATE)) P.A = P.A.set("m:" + n, meaning("count", { n }));
    DOC_NAMES?.prims(this);
    // \AtBeginDocument: its tokens kept, globally, in \sb@bdhook (LaTeX's \@begindocumenthook) and read at \begin{document}
    // (as doc's \AtBeginDocument{\MakeShortVerb{\|}}: run at once, "|" was \verb in the preamble that follows, #622);
    // in the document, read at once. The hook is one token list: bounded as one (limits.tokenList), its copy charged and
    // reserved before it replaces the one before, which a refusal leaves as it was (the correctness review, #631 LATEX631-HOOK-1): so its
    // memory is checked first, setS's own 64 bytes included
    const hook = (cs) => function () {
      const a = this.readArgRaw();
      if (cs !== "sb@edhook" && this.getS("sb:indoc")) { this.pushList(a); return; }
      const h = this.getS("m:" + cs), old = h ? h.body : [], n = old.length + a.length;
      if (n > this.limits.tokenList) throw new BoundError("E-BOUND-TOKENS");
      if (this.memBytes + n * 4 + 128 > this.limits.memBytes) throw new BoundError("E-BOUND-MEMORY");
      this.charge(n); this.reserve(n * 4 + 64);
      this.defineMacro(cs, meaning("macro", { pre: [], delims: [], body: old.concat(a), long: true, prot: false }), true);
    }, atBegin = hook("sb@bdhook"), atLate = hook("sb@bdlate");
    P.prim("AtBeginDocument", atBegin);
    // (\AddToHook{begindocument}: the same; its /before and /end after it, for what they do here, name a style after the
    //  document's own; another hook's code isn't run)
    P.prim("AddToHook", function () {
      const g = (a) => [mkChar(CAT.BGROUP, 123), ...a, mkChar(CAT.EGROUP, 125)], nm = this.readArgRaw(), o = this.readOptRaw(), code = this.readArgRaw(), at = /^\s*begindocument(\/before|\/end)?\s*$/.exec(this.toks2str(nm));
      if (at) { this.pushList(g(code)); (at[1] ? atLate : atBegin).call(this); return; }
      this.emit(this.csTok("AddToHook")); this.pushList([...g(nm), ...(o ? [mkChar(CAT.OTHER, 91), ...o, mkChar(CAT.OTHER, 93)] : []), ...g(code)]);
    });
    // (\AtEndDocument: the same, read at \end{document})
    P.prim("AtEndDocument", hook("sb@edhook"));
    // (\bibliographystyle in the preamble runs at \begin{document}, as LaTeX's does: its macros as they are then; not in a
    //  group there, a \title's or a hook's argument, which only runs if that is printed. Its argument in braces, whatever
    //  it was: \bibliographystyle\sty)
    P.prim("sb@bst", function () { const a = this.readArgRaw(); this.emit(this.csTok("bibliographystyle")); this.pushList([mkChar(CAT.BGROUP, 123), ...a, mkChar(CAT.EGROUP, 125)]); });
    P.prim("bibliographystyle", function () {
      const o = mkChar(CAT.BGROUP, 123), c = mkChar(CAT.EGROUP, 125), l = [this.csTok("sb@bst"), o, ...this.readArgRaw(), c];
      if (this.getS("sb:indoc") || this.groups.length) { this.pushList(l); return; }
      this.pushList([o, ...l, c]); atBegin.call(this);
    });
    P.prim("end", function (t) {
      const raw = this.toks2str(this.readArgShortRaw()), env = raw.trim(), late = env === "document" && this.getS("m:sb@edhook")?.body;
      if (late?.length) { this.defineMacro("sb@edhook", meaning("macro", { pre: [], delims: [], body: [], long: true, prot: false }), true); this.pushArg(raw); this.back(t); this.pushList(late); return; }
      if (env === "columns" && this.groups[this.groups.length - 1]?.kind === "sbcol") this.endGroup("sbcol");
      // (the last cell; closed by another environment's name too, a mistake the text goes on after, but not by a user's
      //  environment, whose end code closes the table itself)
      if (env !== "document" && this.getS("m:end" + env) === undefined) this.endMath(isOpen);
      { const gs = this.groups, n = gs.length, g = gs[n - 1];
        if (g?.kind === "cell" && env !== "document" && (gs[n - 2]?.env === env || this.getS("m:end" + env) === undefined)) {
          if (g.after.length && !g.again) { const after = this.reopen(g); this.pushArg(raw); this.back(t); this.pushList(after); return; }
          this.endGroup("cell");
        } }
      if (env !== "document" && this.getS("m:end" + env) === undefined) this.mark({ k: "ee", env });
      // (an \end that isn't the open environment's, or \end{document} with one still open: LaTeX stops with
      //  "\begin{itemize} on input line 3 ended by \end{itemise}", so check says it (#19368). Only an environment's own
      //  group on top is compared, as LaTeX compares \@currenvir, by the names as written; a user environment's \end runs
      //  its end code first, so that one is not compared here. At \end{document}, each environment still open, under any
      //  \begingroup or brace group)
      const open = (g) => g?.kind === "env" && g.env !== "document";
      const say = (g, end) => this.mark({ k: "err", code: "envend", name: g.raw ?? g.env, text: end, ...(g.bm ? { bm: g.bm } : {}) });
      if (this.getS("sb:envoff") || this.inUnsure()) { /* (the groups no longer LaTeX's, or a branch LaTeX may not take: nothing compared) */ }
      else if (env === "document") { for (let i = this.groups.length - 1; i >= 0 && this.groups[i].env !== "document"; i--) if (open(this.groups[i])) say(this.groups[i], "document"); }
      else if (this.getS("m:end" + env) === undefined) { const g = this.groups[this.groups.length - 1]; if (open(g) && (g.raw ?? g.env) !== raw) say(g, raw); }
      this.pushArg(env);
      coreEnd.call(this, t);
    });
    // \begingroup and \endgroup go on to the renderer too, so what is set between them there (a font switch, beamer's
    // colours) ends with the group, as in TeX
    const coreBG = core("begingroup"), coreEG = core("endgroup");
    P.prim("begingroup", function (t) { coreBG.call(this, t); this.emit(t); });
    P.prim("endgroup", function (t) { this.emit(t); coreEG.call(this, t); });
    // \relax goes on to the renderer (which shows nothing for it), so a length assignment ends where TeX ends it:
    // "\parskip=2pt\relax plus 1pt" keeps "plus 1pt" as text, which TeX prints
    // (as \relax itself, whatever name it was reached by: \let\nothing\relax is \relax, not an unknown \nothing)
    P.prim("relax", function () { this.emit(this.csTok("relax")); });
    // (\advance, \multiply and \divide of anything but a counter, a length: the renderer's, which keeps the lengths)
    for (const nm of ["advance", "multiply", "divide"]) { const f = core(nm); P.prim(nm, function (t) { const u = this.skipSpacesX(); if (u === null) return; const m = isCs(u) ? this.mean(u) : { type: "count" }; if (m?.type !== "count" && !(m?.type === "prim" && m.name === "count")) {
      // (\multiply's and \divide's number, read here to its end, a macro's or a counter's too, and passed on in digits)
      const n = nm !== "advance" && isCs(u) && !/^(?:dimen|skip|muskip)$/.test(this.intern.name(u)) ? (this.scanKeyword("by"), this.scanInt()) : null;
      this.emit(t); this.emit(u); if (n !== null) this.pushList(this.str2toks(String(n)).concat([this.csTok("relax")]));
    } else { this.back(u); f.call(this, t); } }); }
    // beamer's short form \column (beamer's class only: defined at \documentclass{beamer}) in a columns environment: each
    // column a group of its own, as the column environment is (a \renewcommand in one not the next one's), to the next
    // \column or \end{columns}; the command goes on to the renderer. (\begin{column} runs it too, as LaTeX runs an
    // environment's command: there, nothing)
    P.prim("sb@column", function (t) {
      this.endMath(); const top = this.top();
      if (top?.env === "column") return;
      if (top?.kind === "sbcol") this.endGroup("sbcol");
      this.emit(t);
      if (this.groups[this.groups.length - 1]?.env === "columns") this.beginGroup("sbcol");
    });
    // a user environment's end: the end macro's output comes first, then the marker
    P.prim("sb@endgroup", function () { this.endMath(); const g = this.top(); this.mark({ k: "ee", env: g ? g.env : "?" }); this.endGroup("env"); });
    // the document class (the core reads and drops it)
    P.prim("documentclass", function (t) {
      const ev0 = this.ev, i0 = ev0.length;   // (where a missing class is said: the line \documentclass starts on)
      // (read as readArgString reads it, untrimmed: the name's spaces matter to the file looked for)
      const opt = this.readOptRaw(); const rt = this.nextLong() ? this.readArgRaw() : this.shortArg(), raw = this.toks2str(rt), cls = raw.trim();
      this.mark({ k: "cls", cls, opt: opt ? this.toks2str(this.expanded(opt)) : "" }); this.setS("sb:cls", cls, true); this.setS("opt:cls", meaning("data", { data: this.optList(opt, true) }), true); this.loadOwner("cls", cls, opt ? this.toks2str(opt) : "");
      for (const [re, names] of CLASS_NAMES) if (re.test(cls)) for (const nm of names)
        if (this.unset(nm)) this.setS("m:" + nm, meaning("prim", { name: "cls:" + nm, fn() { this.emit(this.csTok(nm)); }, pkg: true }), false);
      // (a class that loads natbib, as pdflatex's \ifdefined\citeauthor reports: acmart unless its last natbib= setting is
      //  false (natbib={false} too); other classes ignore that option. elsarticle's citations are natbib's numbers unless
      //  [authoryear], and it doesn't load natbib at all with [nonatbib])
      if (NATBIB_CLASSES.test(cls)) {
        const co = opt ? this.toks2str(opt) : "";
        const off = (cls === "acmart" && lastClassOpt(co, "natbib") === "false") || (cls === "elsarticle" && lastClassOpt(co, "nonatbib") !== null);
        // (elsarticle passes its sort, compress and sort&compress on to natbib, as pdflatex's [see 1–3, p. 5] shows)
        const pass = cls === "elsarticle" ? ["sort", "compress", "sort&compress"].filter((o) => lastClassOpt(co, o) !== null) : [];
        // (aastex and elsarticle's [authoryear] cite natbib's authors and years, as pdflatex's "(Jones et al. 1990)" shows:
        //  marked so, the renderer's author-year citations; REVTeX's and acmart's numbers, "[1, 2]" for "[Young(2020a), …]",
        //  are the renderer's too (natOpts); achemso's natbib not marked, as its list, mcite's, isn't read,
        //  and \citealt and the rest undefined there, said so: without the mark they'd have no author, year or number)
        if (!off) {
          this.setS("sb:natbib", "1", true);
          // (by number, letters dropped: elsarticle unless [authoryear], acmart, and REVTeX but for rmp and [author-year];
          //  achemso's citations are its labels here, letters kept)
          { const els = cls === "elsarticle", has = (o) => lastClassOpt(co, o) !== null; natLoad(this, els ? !has("authoryear") : cls === "acmart" || (/^revtex/.test(cls) && !revMode(cls, co).ay), els); if (cls === "acmart") this.setS("sb:acm", "1", true); }   // (its own two \citestyles)
          if (cls !== "achemso") natAlts(this, /^revtex/.test(cls) ? REV_ALT : []);
          if (cls === "elsarticle" && lastClassOpt(co, "authoryear") === null) this.mark({ k: "natbib", opt: this.passed("natbib", ["numbers", ...pass].join(",")) });
          else if (cls !== "achemso") this.mark({ k: "natbib", opt: this.passed("natbib", pass.join(",")) });
        }
      }
      // (the class's own commands that number: the matter switches, memoir's secnumdepth by name)
      const own = /^(book|amsbook|memoir|scrbook)$/.test(cls) ? ["frontmatter", "mainmatter", "backmatter"] : [];
      if (cls === "memoir") own.push("setsecnumdepth", "maxsecnumdepth");
      for (const nm of own) this.defineMacro(nm, meaning("macro", { pre: [], delims: [], body: [this.csTok("sb@" + nm)], long: false, prot: false }), true);
      { const c = this.toks2str(this.expanded(rt)).trim(); this.loadOwned(c === "subfiles" ? "import" : c, opt); }   // (the class subfiles has no \subfile, the package has)
      { const u = urlOwners(URL_CLASSES, cls); if (u) this.defineUrl(u); this.urlLoads(URL_CLASSES, cls); }
      DOC_NAMES?.cls(this, cls, opt ? this.toks2str(opt) : "");
      // (a class not TeX Live's: asked of the host by its file name, as \input asks; marked for latex check only when the
      //  host found no such file (absent), never when it couldn't look (outside the folder, too many files, not read yet).
      //  The name as pdfLaTeX looks for it: leading spaces dropped, a trailing one kept ("article .cls"); a name with a
      //  control sequence in it (\documentclass{\cls}) is expanded by LaTeX, not here, so not looked for)
      const nm = raw.replace(/^ +/, "");
      if (!TEXLIVE_CLASSES.has(nm) && !nm.includes("\\")) {
        const f = nm + ".cls";
        this.mark({ k: "inref", name: f });
        const r = INPUT_RESOLVE ? INPUT_RESOLVE(f) : this.files.has(this.mainDir + f) ? { key: this.mainDir + f } : { why: "not found", absent: true };
        if (r && r.absent && !r.key) {
          const e = { k: "err", code: "class", name: nm, text: r.why || "not found" };
          // (at the \documentclass's own line: before the markers of the lines its arguments ran over)
          if (this.ev === ev0) { this.mark(e); ev0.pop(); ev0.splice(i0, 0, e); } else this.mark(e);
        }
      }
      if (cls === "beamer") this.setS("m:column", this.getS("m:sb@column"), true);
      // (the class's secnumdepth and tocdepth, as TeX Live's classes set them: book, report and KOMA's two 2, memoir 1, the
      //  rest (article) 3, llncs's tocdepth 0; so an \addtocounter on them starts from the class's value)
      { const d = depthOf(cls); for (const c of ["secnumdepth", "tocdepth"]) { const r = this.counterReg(c); if (r >= 0) this.regSet(r, c === "tocdepth" ? tocDepthOf(cls) : d, true); } this.setS("sb:tocd", tocDepthOf(cls), true); }
      this.pushArg(cls);
      coreClass.call(this, t);
      // (LaTeX's numbering of headings: each level's \the<counter> its parent's and its own, a book's sections within
      //  chapters (amsbook's reset by them, not prefixed), and each counter reset by its parent's step, so \the<counter>
      //  reads as the class prints it; \thepart roman, or arabic, ARABIC_PART)
      const def = this.defThe.bind(this), book = hasChapters(cls), lv = LEVELS.slice(1);
      // (the class's own \theequation, told from a document's \arabic{equation} by its space: the renderer adds the section
      //  or the chapter the equations are numbered within, render.mjs's tagSrc)
      def("equation", "\\arabic{ equation}");
      def("mpfootnote", "\\alph{mpfootnote}"); if (!ARABIC_PART.test(cls)) def("part", "\\Roman{part}");
      for (let k = depthOf(cls) < 3 ? 1 : 2; k < lv.length; k++) def(lv[k], "\\the" + lv[k - 1] + ".\\arabic{" + lv[k] + "}");
      // (scrbook's \thesection from the start one that asks the matter, \thesbpre, so a document's own is never written over)
      if (cls === "scrbook") { def("sbpre", "\\thechapter."); def("section", "\\thesbpre\\arabic{section}"); }
      for (let k = book ? 0 : 1; k < lv.length - 1; k++) this.setS("cl:" + lv[k], meaning("data", { data: k ? [lv[k + 1]] : [lv[1], "footnote"] }), true);
      // (each format's meaning as the class leaves it, before any of the document's: a group's end that gives this back is
      //  LaTeX's default for the level (markFormat, endGroup), whatever the document assigned earlier, \def or \let)
      const none = meaning("data", { data: "none" });
      for (const n of FORMAT_LIST) this.setS("fmtbase:" + n, this.getS("m:" + n) ?? none, true);
    });
    // \appendix as LaTeX's: a book's chapters, else the sections, counted again from 0 and lettered (\Alph), whatever
    // the document's \the was; then on to the renderer
    P.prim("appendix", function (t) {
      const c = hasChapters(this.getS("sb:cls") ?? "") ? "chapter" : "section";
      // (and the level below it, from 0 too)
      if (this.getS("sb:cls") !== "beamer") for (const x of [c, LEVELS[LEVELS.indexOf(c) + 1]]) { const r = this.counterReg(x); if (r >= 0) this.regSet(r, 0, true); }
      this.defThe(c, "\\Alph{" + c + "}");
      // (and its format, the renderer's, marked: a group's end after it compares with this global meaning, so gives \Alph
      //  back, not the document's format from before \appendix; beamer's appendix keeps its numbers)
      if (this.getS("sb:cls") !== "beamer") this.mark({ k: "fmt", name: "the" + c, tpl: "\\Alph{" + c + "}" });
      this.emit(t);
    });
    // \penalty<number>: a line-breaking hint, nothing to see in the preview (BibTeX's plainnat writes "156:\penalty0 2399");
    // the number read as TeX reads it, and dropped
    P.prim("penalty", function () { this.scanInt(); });
    // \sb@geometry, the package's \geometry{...} (defined when it is loaded): in the preamble, its options, as
    //  \usepackage[...]{geometry}'s (geometry's own is the preamble's only)
    P.prim("sb@geometry", function () { const a = this.readArgRaw(), s = this.toks2str(a); if (!this.getS("sb:indoc")) this.mark({ k: "geom", opt: /^\s*\\/.test(s) ? s : this.toks2str(this.expanded(a)) }); });
    // \usepackage and \RequirePackage: natbib's options marked (how its citations look: numbers, sort, compress), then
    //  the core's
    // (natbib's other citations, defined as it loads: a document without it, or before it, may define these names itself;
    //  and after it: loaded again, natbib defines nothing)
    // (\Citet and the others with a capital are those without, their first author's capital; \citefullauthor is \citeauthor*)
    const NAT_CAP = ["Citet", "Citep", "Citealt", "Citealp", "Citeauthor"], NAT_ALT = ["citealt", "citealp", "citeauthor", "citeyear", "citeyearpar", "citenum", "citefullauthor", "citetalias", "citepalias", ...NAT_CAP], REV_ALT = ["onlinecite", "textcite"];   // (the last two REVTeX's own)
    const NAT_SET = { setcitestyle: 1, bibpunct: 6, citestyle: 1 };
    // (\citetext and \defcitealias leave the document's own, defined before it, as natbib does; the others replace it)
    const natAlts = (m, more = []) => { if (m.getS("sb:natalt")) return; m.setS("sb:natalt", "1", true); for (const nm of [...NAT_ALT, ...more]) m.setS("m:" + nm, m.getS("m:sb@" + nm), true); for (const nm of ["citetext", "defcitealias"]) if (m.getS("m:" + nm) === undefined) m.setS("m:" + nm, m.getS("m:sb@" + nm), true); };
    // (\natexlab{a}, the letter BibTeX gives a year: natbib defines it at \begin{document}, over the document's own, and
    //  again at each of these settings there, for its group: a macro that drops the letter by number, else prints it. sb:natnum
    //  the mode: the options', then the last setting's; \bibpunct's and \citestyle's outlive their group, \setcitestyle's
    //  doesn't)
    const NAT_STYLES = /^(?:(plain|abbrv|unsrt|alpha|cospar|esa|nature)|(?:plain|abbrv|unsrt)nat|agu|named|aa|agsm|kluwer|dcu|egu|egs|anngeo|copernicus|chicago|nlinproc)$/;   // ([1]: by number)
    // (natbib's \setcitestyle, \bibpunct and \citestyle, each [its number, its group's depth, itself: name, 1 in the document,
    //  arguments], all in order (sb:nst), and the numbers of those whose group is still open (sb:nsl): part of what they set
    //  outlives the group (natbib.mjs natSet). One given again in the same group, or after its group ended with none still open
    //  given since (which may have read what it left), counts where it is last, so the list doesn't grow with the source; an argument past 1,000 characters is cut)
    for (const nm in NAT_SET) P.prim("sb@" + nm, function () {
      const o = nm === "bibpunct" ? this.readOptRaw() : null, g = nm !== "setcitestyle", a = Array.from({ length: NAT_SET[nm] }, () => { const t = this.readArgShortRaw(); return g ? t : ungroup(t); }), bp = nm === "bibpunct", s = a.map((t) => { const r = bp ? this.toks2str(t) : ""; return (bp && !r.includes("@") ? r : this.toks2str(this.expanded(t))).slice(0, 1000); }), x = bp ? this.toks2str(a[3]).slice(0, 1000) : s[0];   // (expanded; \bibpunct's where it is used, natNow, unless a name has an @)
      if (bp) s[3] = x;
      let v, d = 0;   // (the mode it sets, undefined for none; null for a \citestyle natbib doesn't know, which changes nothing)
      if (nm === "bibpunct") v = /^[ns]$/.test(x);
      else if (nm === "citestyle") { const s = NAT_STYLES.exec(x) ?? (this.getS("sb:acm") && /^acm(?:(numeric)|authoryear)$/.exec(x)); v = s ? !!s[1] : null; }
      else for (const o of x.replace(/\\[^]|[^]/g, (c) => { d += (c === "{") - (c === "}"); return c === "," && d > 0 ? ";" : c; }).split(",")) if (/^{?authoryear}?$/.test(o)) v = false; else if (/^{?(numbers|super)}?$/.test(o)) v = true;
      if (v !== null) { if (v !== undefined) { this.setS("sb:natset", "1", g); this.setS("sb:natnum", v ? "1" : "", g); } if (this.getS("sb:indoc")) natLab(this); }
      const op = JSON.stringify([nm, this.getS("sb:indoc") ? 1 : 0, o && this.toks2str(o).slice(0, 1000), ...s]), depth = this.groups.length;
      const all = JSON.parse(this.getS("sb:nst") || "[]"), here = JSON.parse(this.getS("sb:nsl") || "[]"), id = 1 + (all.at(-1)?.[0] ?? 0);
      const open = all.findLastIndex(([i]) => here.includes(i)), kept = all.filter(([i, d, x], k) => x !== op || (here.includes(i) ? d !== depth : k < open)).slice(-63);
      this.setS("sb:nst", JSON.stringify([...kept, [id, depth, op]]), true);
      this.setS("sb:nsl", JSON.stringify([...here.filter((i) => kept.some((k) => k[0] === i)), id]));
    });
    // (\bibpunct's arguments but its letter, their macros as they are at the citation, as LaTeX prints them there)
    const punctNow = (m, x) => (/^\["bibpunct".*\\/.test(x) ? JSON.stringify(JSON.parse(x).map((s, i) => (i < 2 || i === 6 || !s?.includes("\\") ? s : m.toks2str(m.expanded(m.tokenizeString(s))).slice(0, 1000)))) : x);
    // (those settings at a citation or a list, for its mark: [1 if its group is open, itself])
    const natNow = (m) => { const all = m.getS("sb:nst"), here = all && JSON.parse(m.getS("sb:nsl") || "[]"); return all && JSON.stringify(JSON.parse(all).map(([i, , x]) => [here.includes(i) ? 1 : 0, punctNow(m, x)])); };
    // (elsarticle's \biboptions: more of natbib's own options, before any of the others; in the document too the whole
    //  document's, LaTeX's next run reading them at its start: the citations and the list's letters, not those before it)
    P.prim("sb@biboptions", function () {
      const x = this.toks2str(this.expanded(this.readArgShortRaw())).slice(0, 1000);
      if (x.split(",").includes("authoryear") && !this.getS("sb:natset")) { this.setS("sb:natnum", "", true); if (this.getS("sb:indoc")) natLab(this, true); }
      this.mark({ k: "natbib", opt: x, more: true });
    });
    const usePkg = (core) => function (t) {
      const opt = this.readOptRaw(); const names = this.pkgNames(), optsOf = (n) => this.passed(n, opt ? this.toks2str(this.expanded(opt)) : "");
      if (names.split(",").some((x) => x.trim() === "natbib")) { this.mark({ k: "natbib", opt: optsOf("natbib") });
        if (!this.getS("sb:natbib")) { const os = new Set((optsOf("natbib") + "," + (this.getS("opt:cls")?.data ?? []).map((l) => this.toks2str(l)).join(",")).split(",").map((x) => x.trim())); natLoad(this, !os.has("authoryear") && (os.has("numbers") || os.has("super"))); }
        this.setS("sb:natbib", "1", true); natAlts(this); }
      // (geometry's options, its page: page.mjs)
      // (and \geometry defined, as the package defines it: a document's own \geometry, without the package, stays its own)
      if (names.split(",").some((x) => x.trim() === "geometry")) {
        // (\PassOptionsToPackage's first; macros in them expanded, as LaTeX does)
        this.mark({ k: "geom", opt: (this.getS("opt:pkg:geometry")?.data ?? []).concat(opt ? [opt] : []).map((o) => this.toks2str(this.expanded(o))).filter(Boolean).join(",") });
        this.defineMacro("geometry", meaning("macro", { pre: [], delims: [], body: [this.csTok("sb@geometry")], long: false, prot: false }), true);
      }
      // (amsthm loaded: its theorem heads end with a period. By name, through a macro's text (\usepackage{\thmpkg}), or as
      //  ntheorem's [amsthm] option)
      const ns = names.split(",").map((x) => x.trim());
      if (ns.includes("amsthm") || (ns.includes("ntheorem") && optsOf("ntheorem").split(",").some((x) => x.trim() === "amsthm"))) this.mark({ k: "amsthm" });
      // (the names, for check: render.mjs says each package the preview neither draws nor ignores, packages.mjs. A name
      //  that isn't one (a macro left unexpanded) is not said, and of more than 64 only the ones the preview knows.
      //  A package beside the .tex (a conference's style file) is the document's own: asked of the host as an \input's file is, and said only once the host has looked
      //  and it isn't there; "local" while it is, "pending" until then)
      const list = [...new Set(names.split(",").map((x) => x.trim().replace(/^(\.\/)+/, "")).filter((x) => /^[A-Za-z0-9_.@+-]+$/.test(x)))], said = list.filter((n, i) => i < 64 || !needsSaying(n)), where = {}, reads = [], keyOf = {};
      // (xspace's \xspace, the core's \sb@xspace, defined by the package, never over a document's own)
      if (list.includes("xspace") && this.unset("xspace")) this.setS("m:xspace", this.getS("m:sb@xspace"), false);
      for (const n of said) {
        if (!needsSaying(n)) continue;
        this.mark({ k: "inref", name: n + ".sty" });
        const r = INPUT_RESOLVE ? INPUT_RESOLVE(n + ".sty") : (this.files.has(this.mainDir + n + ".sty") ? { key: 1 } : { why: "not found" });
        // (there, or there but unreadable (too large, a link outside): the document's own; only "not found" is absent)
        if (r.key || (r.why && !/^not found/.test(r.why) && r.why !== "not read yet")) where[n] = "local"; else if (r.why === "not read yet") where[n] = "pending";
        // (read, as LaTeX reads a package: in order, each once, with @ a letter: only a .sty the host has given)
        if (LOCAL_STY && r.key && /\.sty$/i.test(r.key) && this.files.has(r.key)) { reads.push(r.key); keyOf[n] = r.key; if (STY_READ.length < 64) STY_READ.push(n); }
      }
      // The boxes chunk supplies package meanings only after local package resolution.
      for (const n of list) if (boxPackage(n, where)) this.boxPackage?.(n, opt);
      this.mark({ k: "pkg", names: said, where, opt: opt ? this.toks2str(opt) : "" });
      // (a package whose file is read here, in order, isn't the core's to read again: with the host's key the same
      //  path as the core's own (mainDir + name), it would be read twice, the second time after the later packages)
      this.pushArg(Object.keys(keyOf).length ? names.split(",").filter((x) => !keyOf[x.trim().replace(/^(\.\/)+/, "")]).join(",") : names);
      core.call(this, t);
      // (each package in the line's order: one beside the .tex read first, then its registered commands defined; a later
      //  package's only after an earlier one's file, as LaTeX loads them, \usepackage{edition,hyperref})
      //  (hyperref's \href and url's \url too: defined at their package's turn, so an earlier package's file doesn't see them)
      const steps = list.map((n) => ({ name: n, opt: optsOf(n), own: opt, key: keyOf[n], url: urlOwners(URL_PACKAGES, n) }));
      if (!reads.length) for (const st of steps) this.ownPkg(st);
      else { (this.pkgFrames ??= []).push({ steps, cat: this.cat(64), opts: this.optList(opt, true) }); this.setS("cat:64", CAT.LETTER, false); this.nextPkg(); }
    };
    // (the next of a \usepackage line's own packages, after the one before it has been read to its end: one file open at a
    //  time, so a package's own \RequirePackage runs inside it, before its later lines, as in LaTeX; the line's last one
    //  read, @ goes back to what it was before the line)
    P.prim("sb@nextpkg", function () { this.nextPkg(); });
    // (a package's own size commands, \renewcommand\normalsize{\@setfontsize\normalsize\@xpt\@xipt}, and LaTeX 2.09's
    //  \@setsize\small{11pt}\ixpt\@ixpt: their arguments read, as LaTeX reads them, and the size passed on to the
    //  renderer unexpanded, which draws \normalsize and the rest itself; expanded, the size would run its own definition
    //  again, without end)
    //  (each argument read whole, braced or not; only LaTeX's own sizes go on, a document's own (\mysize) is nothing, the
    //  font size not drawn)
    const SIZES = new Set(["tiny", "scriptsize", "footnotesize", "small", "normalsize", "large", "Large", "LARGE", "huge", "Huge"]);
    const sizeOf = (m, a) => { const t = a.filter((x) => !(!isCs(x) && catOf(x) === CAT.SPACE)); return t.length === 1 && isCs(t[0]) && SIZES.has(m.intern.name(t[0])) ? t[0] : null; };
    P.prim("@setfontsize", function () { const cs = sizeOf(this, this.readArgRaw()); this.readArgRaw(); this.readArgRaw(); if (cs !== null) this.emit(cs); });
    P.prim("@setsize", function () { const cs = sizeOf(this, this.readArgRaw()); this.readArgRaw(); this.readArgRaw(); this.readArgRaw(); if (cs !== null) this.emit(cs); });
    P.prim("usepackage", usePkg(coreUse));
    // (a package file's own declarations, read in the document's own packages above: each takes its arguments; its
    //  options, below)
    // (ulem's \newcommand\hl{\bgroup\markoverwith{...}\ULon}: \ULon{text} ends the group)
    P.prim("markoverwith", function () { this.readArgRaw(); });
    P.prim("ULon", function () { const a = this.readArgRaw(); this.pushList([this.csTok("uline"), mkChar(CAT.BGROUP, 123), ...a, mkChar(CAT.EGROUP, 125), this.csTok("egroup")]); });
    P.prim("ProvidesPackage", function () { this.readArgRaw(); this.readOptRaw(); });
    P.prim("ProvidesFile", function () { this.readArgRaw(); this.readOptRaw(); });
    P.prim("NeedsTeXFormat", function () { this.readArgRaw(); this.readOptRaw(); });
    // (its options, as pdflatex runs them: \ProcessOptions, those declared, in that order, that its \usepackage gives it,
    //  or a \PassOptionsToPackage, or the class was given; then \DeclareOption*'s code for each other one of its own.
    //  Starred: the class's it declares, then its own but those, each as it comes. One at a time, so an option's code can
    //  declare another; a declared one's code is gone once it has run, \DeclareOption*'s stays)
    const frame = (m) => { const fr = m.pkgFrames?.at(-1), st = fr?.steps[0]; if (st) { st.decl ??= new Map(); st.names ??= []; st.opts = fr.opts; } return st; };
    const opts = (m, k) => m.getS("opt:" + k)?.data ?? [];
    const setCur = (m, l) => m.defineMacro("CurrentOption", meaning("macro", { pre: [], delims: [], body: l, long: false, prot: false }), false);
    // (it: gives {o, code} at each turn; \CurrentOption is o while its code runs, and after them all what it was before)
    const runOpts = (m, it, end) => { (m.optRuns ??= []).push({ it, end, was: end ? [] : m.mean(m.csTok("CurrentOption"))?.body ?? [] }); m.pushList([m.csTok("sb@nextopt")]); };
    P.prim("sb@nextopt", function () {
      const run = this.optRuns?.at(-1); if (!run) return;
      const { value: x, done } = run.it.next();
      if (done) { this.optRuns.pop(); setCur(this, run.was); run.end?.(); return; }
      this.charge(x.o.length + 1); setCur(this, x.o); this.pushList(x.code.concat([this.csTok("sb@nextopt")]));
    });
    P.A = P.A.set("m:CurrentOption", meaning("macro", { pre: [], delims: [], body: [], long: false, prot: false }));
    P.prim("DeclareOption", function () {
      const t = this.skipSpacesRaw(), any = t === mkChar(CAT.OTHER, 42); if (!any && t !== null) this.back(t);
      const o = any ? null : this.expanded(this.readArgRaw()), code = this.readArgRaw(), fr = frame(this);
      if (any) { if (fr) fr.other = code; } else if (fr) { const k = this.toks2str(o); fr.names.push(k); fr.decl.set(k, { o, code }); }
    });
    P.prim("ExecuteOptions", function () {
      const l = this.optList(this.readArgRaw()), fr = frame(this), m = this;
      if (fr) runOpts(this, (function* () { for (const x of l) { const o = strip(x), d = fr.decl.get(m.toks2str(o)); if (d?.code) yield { o, code: d.code }; } })());
    });
    for (const to of ["Package", "Class"]) P.prim("PassOptionsTo" + to, function () {
      const l = this.optList(this.readArgRaw()), names = this.toks2str(this.expanded(this.readArgRaw())), k = "pkg:" + names, was = opts(this, k);
      // (lazy renderers can decline unsupported settings from the commands actually expanded, including inputs)
      if (to === "Package") this.mark({ k: "pkgopt", names: names.split(",").map((n) => n.trim()), opt: l.map((o) => this.toks2str(o)).join(",") });
      this.charge(was.length + 1); this.setS("opt:" + k, meaning("data", { data: was.concat(l) }), true);
    });
    // (outside a package file, nothing; one list, bounded as \AtBeginDocument's)
    P.prim("AtEndOfPackage", function () {
      const a = this.readArgRaw(), st = this.pkgFrames?.at(-1)?.steps[0]; if (!st || st.atEnd === null) return;
      const n = (st.atEnd?.length ?? 0) + a.length;
      if (n > this.limits.tokenList) throw new BoundError("E-BOUND-TOKENS");
      this.charge(n); this.reserve(n * 4); st.atEnd = (st.atEnd ?? []).concat(a);
    });
    // (its libraries as \usepackage[...]{tcolorbox} takes them; the command goes on to the renderer)
    P.prim("tcbuselibrary", function () {
      const a = this.readArgRaw(); this.loadOwned("tcolorbox", a);
      this.emit(this.csTok("tcbuselibrary")); this.pushList([mkChar(CAT.BGROUP, 123), ...a, mkChar(CAT.EGROUP, 125)]);
    });
    P.prim("OptionNotUsed", function () {});
    P.prim("ProcessOptions", function () {
      const t = this.skipSpacesRaw(), given = t === mkChar(CAT.OTHER, 42); if (!given && t !== null) this.back(t);
      const fr = frame(this), m = this; if (!fr) return;
      const keyed = (l) => l.map((x) => { const o = strip(x), k = m.toks2str(o); return { o, k, raw: o === x ? k : null }; }), cls = keyed(opts(this, "cls")), own = keyed(opts(this, "pkg:" + fr.name).concat(fr.opts));
      const names = [...fr.names]; this.charge(cls.length + own.length + names.length);
      // (one's code run, then gone, a new one it gave itself too: a later option can declare it again)
      const once = function* (k, o) { const d = fr.decl.get(k); if (d?.code) { yield { o: o ?? d.o, code: d.code }; fr.decl.get(k).code = []; } };
      runOpts(this, (function* () {
        if (given) for (const x of cls) yield* once(x.k, x.o);
        else {
          const asked = new Set([...cls, ...own].map((x) => x.raw));   // (one in braces, {a}, isn't seen here but below, as in LaTeX)
          for (const k of names) if (asked.has(k)) yield* once(k);
        }
        // (one an earlier \ProcessOptions was through with: an unknown one, starred only)
        for (const x of own) { const d = fr.decl.get(x.k), code = d ? d.code ?? (given && fr.other) : fr.other; if (code) yield { o: x.o, code }; }
      })(), () => { for (const d of fr.decl.values()) d.code = null; });
    });
    P.prim("RequirePackage", usePkg(core("RequirePackage")));
    // labels and references: the key is kept as a marker
    P.prim("label", function (t) {
      const o = this.getS("sb:cls") === "beamer" && this.shortOpt(60, 62);
      const key = this.readArgString();
      this.mark({ k: "label", key, spec: o ? this.toks2str(o) : undefined });
      this.pushArg(key);
      coreLabel.call(this, t);
    });
    // (and the starred forms the packages define, their "*" read here, never taken for the key: hyperref's \ref*, \pageref*,
    //  \autoref*, \nameref* and cleveref's \cref*, \Cref*, a reference without a link (marked star); natbib's \cite*,
    //  \citet*, \citep*, with every author and still linked (not marked); its \citeyear and \citeyearpar have none, and take
    //  a "*" for their key, as LaTeX does. \eqref has none, as in LaTeX)
    const STARRED = new Set(["ref", "pageref", "autoref", "nameref", "cref", "Cref", "cite", "citep", "citet", "citealt", "citealp", "citeauthor", ...NAT_CAP, ...REV_ALT]);
    const CITES = new Set(["cite", "citep", "citet", ...NAT_ALT, ...REV_ALT]);
    // (the classes that load natbib themselves, exactly those probed with pdflatex (\ifdefined\citeauthor just after each
    //  loads; the same set as the generated table of classes' implied packages). It goes when that table lands: then
    //  natbib's loading is asked of it, the package and the classes in one place)
    const NATBIB_CLASSES = /^(revtex4|revtex4-1|revtex4-2|acmart|aastex631|aastex701|achemso|elsarticle)$/;
    // (a class option's last setting, key=value with the value's braces taken off ({false}); "key" alone is "true"; null if
    //  not given. Split at the commas outside braces)
    const lastClassOpt = (s, key) => {
      const items = []; let d = 0, cur = "";
      for (const ch of s) { if (ch === "{") d++; else if (ch === "}") d--; if (ch === "," && d === 0) { items.push(cur); cur = ""; } else cur += ch; }
      items.push(cur);
      let v = null;
      for (const it of items) { const m = /^\s*([^=\s]+)\s*(?:=\s*([\s\S]*?))?\s*$/.exec(it); if (!m || m[1] !== key) continue; let x = m[2] ?? "true"; const g = /^\{([\s\S]*)\}$/.exec(x); if (g) x = g[1].trim(); v = x; }
      return v;
    };
    // (a note that is one group, [{}] or [{p.~5}]: natbib reads it without its braces, so [{}] is an empty note, left out)
    const ungroup = (ts) => {
      if (!ts || ts.length < 2 || isCs(ts[0]) || catOf(ts[0]) !== CAT.BGROUP) return ts;
      let d = 0; for (let i = 0; i < ts.length; i++) { const x = ts[i]; if (isCs(x)) continue; const c = catOf(x); if (c === CAT.BGROUP) d++; else if (c === CAT.EGROUP && --d === 0 && i < ts.length - 1) return ts; }
      return ts.slice(1, -1);
    };
    for (const nm of ["ref", "eqref", "pageref", "cite", "cref", "Cref", "autoref", "citep", "citet", "nameref", ...NAT_ALT, ...REV_ALT]) P.prim((NAT_ALT.includes(nm) || REV_ALT.includes(nm) ? "sb@" : "") + nm, function (t) {
      if (DOC_NAMES?.first(this, nm, t)) return;
      const s = STARRED.has(nm) ? this.nextRaw() : null, star = s !== null && !isCs(s) && codeOf(s) === 42;
      if (s !== null && !star) this.back(s);
      let opt = this.readOptRaw(), pre = null;
      // (natbib's two notes, \citep[see][p.~5]{k}: the first before the citation, the second after it; one alone is the
      //  note after. Only where natbib is loaded: elsewhere LaTeX's \cite takes one)
      if (opt !== null && CITES.has(nm) && this.getS("sb:natbib") === "1") { const o2 = this.readOptRaw(); if (o2 !== null) { pre = opt; opt = o2; } pre = ungroup(pre); opt = ungroup(opt); }
      const al = /alias$/.test(nm), key = al ? aliasKey(this) : this.readArgString(), ns = CITES.has(nm) && natNow(this);
      // (a note's own macros expanded, as LaTeX typesets it: \cite[\apj]{k} with \newcommand{\apj}{Local} is [1, Local];
      //  what the machine leaves, a command the renderer draws, stays as written for it)
      const noteOf = (ts) => { if (!ts || !ts.length) return ts; this.pushList([mkChar(CAT.BGROUP, 123), ...ts, mkChar(CAT.EGROUP, 125)]); return this.readGroupExpanded(); };
      pre = noteOf(pre); opt = noteOf(opt);
      // (natbib's \citep* and \citet*: every author, the long form of an author-year label (marked all), still linked)
      const full = nm === "citefullauthor", cap = NAT_CAP.includes(nm), lz = al && key.includes("\\"), as = al ? (lz ? JSON.parse(this.getS("sb:cals") || "[]") : key.split(",").filter((k) => k.trim())) : null;   // (lz: a picture's loop variable in the key: every alias, for the renderer to choose from)
      this.mark({ k: "ref", cmd: full ? "citeauthor" : cap ? nm.toLowerCase() : nm, key, ...(cap ? { cap: true } : {}), ...(as ? { as: as.length } : {}), ...(lz ? { al: as } : {}), opt: opt ? this.toks2str(opt) : null, ...(ns ? { ns } : {}), ...(pre ? { pre: this.toks2str(pre) } : {}), ...(star && !CITES.has(nm) ? { star: true } : {}), ...(full || (star && CITES.has(nm)) ? { all: true } : {}) });
      // (each key's alias after it, a group, expanded and typeset as text is: render.mjs aliases)
      if (as) this.pushList(as.flatMap((k) => [mkChar(CAT.BGROUP, 123), ...(this.getS("sb:cal:" + k.trim())?.data ?? this.str2toks("(alias?)")), mkChar(CAT.EGROUP, 125)]));
    });
    // (\defcitealias{key}{Paper~I}: what \citetalias and \citepalias print for it; the key's macros expanded)
    const aliasKey = (m) => m.toks2str(m.expanded(m.readArgRaw())).trim();
    P.prim("sb@defcitealias", function () { const key = aliasKey(this); this.setS("sb:cal:" + key, meaning("data", { data: this.readArgRaw() })); this.setS("sb:cals", JSON.stringify([...JSON.parse(this.getS("sb:cals") || "[]").filter((k) => k !== key), key].slice(-500))); });
    // (natbib's \citetext{see \citealp{k}}: its text between the citations' brackets, each a citation without a key)
    P.prim("sb@citetext", function () {
      const a = this.readArgRaw(); this.citeBracket(0); this.pushList([...a, this.csTok("sb@citetextend")]);
    });
    P.prim("sb@citetextend", function () { this.citeBracket(1); });
    P.citeBracket = function (end) { const ns = natNow(this); this.mark({ k: "ref", cmd: "citetext", key: "", opt: null, end, ...(ns ? { ns } : {}) }); };
    // \newcommand (and \newcommand*) on a name that already has a meaning: LaTeX's "already defined" error, and the old
    // meaning stays (the core's own prim reported E-ALREADY-DEFINED but redefined anyway); the arguments are consumed
    // (\def\thefootnote{*}, \let\thefootnote\relax: the note's format passed on too. \let to a character, or to a command
    //  the renderer draws (\dag), is \def's with it as the text; \edef's counters keep the value they have there: the
    //  renderer's, taken at the mark, so named footnote@<n>, the n-th such definition)
    const coreDef0 = core("def");
    for (const nm of ["def", "gdef", "edef", "xdef", "let"]) {
      const f = core(nm);
      P.prim(nm, function (t) {
        const c = this.nextRaw(); if (c === null) return; this.back(c);
        const n = isCs(c) ? this.intern.name(c) : "";
        if (!/^the(mp)?footnote$|^thepart$/.test(n)) { f.call(this, t); return; }
        const before = this.getS("m:" + n), glob = nm === "xdef" || this.prefix & 1; let g = f;
        if (nm === "let") {
          this.nextRaw(); let x = this.nextRaw(); while (x === SPACE_TOK) x = this.nextRaw();
          if (x === mkChar(CAT.OTHER, 61)) { x = this.nextRaw(); if (x === SPACE_TOK) x = this.nextRaw(); }
          if (x === null) return;
          if (isCs(x) ? !this.mean(x) : catOf(x) === CAT.OTHER || catOf(x) === CAT.LETTER) { g = coreDef0; this.pushList([c, mkChar(CAT.BGROUP, 123), x, mkChar(CAT.EGROUP, 125)]); }
          else this.pushList([c, x]);
        }
        g.call(this, t);
        const d = this.getS("m:" + n);
        if ((nm === "edef" || nm === "xdef") && d?.type === "macro") {
          const k = (this.getS("sb:frozen")?.data ?? 0) + 1; let open = false, any = false;
          const body = d.body.flatMap((x) => {
            const w = isCs(x) ? this.intern.name(x) : "";
            if (/^(arabic|roman|Roman|alph|Alph|fnsymbol)$/.test(w)) open = true;
            else if (/^c@[^@]+$/.test(w)) { any = true; return [this.csTok(w + "@" + k)]; }
            else if (!w && codeOf(x) === 64) open = false;
            else if (open && !w && catOf(x) === CAT.EGROUP) { open = false; any = true; return [...this.str2toks("@" + k), x]; }
            return [x];
          });
          if (any) { this.setS("sb:frozen", meaning("data", { data: k }), true); this.setS("m:" + n, meaning("macro", { pre: d.pre, delims: d.delims, body, long: d.long, prot: d.prot }), glob); }
        }
        this.markFormat(n, before);
      });
    }
    // (all three: a name that is \relax, as \csname x\endcsname leaves an undefined one, is free to \newcommand and
    //  \providecommand, as LaTeX's \@ifdefinable has it: all but \relax itself and the names beginning with "end"; a
    //  number's or a list label's format is passed on, markFormat)
    for (const nm of ["newcommand", "renewcommand", "providecommand"]) {
      const coreDef = core(nm);
      P.prim(nm, function (t) {
        const s0 = this.skipSpacesRaw(); const star = s0 === mkChar(CAT.OTHER, 42); if (!star && s0 !== null) this.back(s0);
        const cs = this.csArg(); if (cs === null) return;
        const name = this.intern.name(cs), k = "m:" + name;
        if (nm !== "renewcommand" && !/^(relax$|end)/.test(name) && this.getS(k) && this.unset(name)) this.setS(k, undefined, false);
        const before = this.getS(k);
        // (\magma, ours, gives way to the document's: Magma is a Sagebrush extension, not a package's command)
        const dup = nm === "newcommand" && before !== undefined && !(name === "magma" && before === ourMagma);
        // (\providecommand of a format LaTeX always defines, \labelenumi, \thesection: it exists, so nothing changes)
        if (dup || (nm === "providecommand" && FORMAT_NAMES.test(name))) {
          if (dup) this.d("E-ALREADY-DEFINED");
          this.readOptRaw(); this.readOptRaw(); this.readArgRaw(); this.finishAssignment();
          if (dup) this.mark({ k: "err", code: "already-defined", name, pkg: before.pkg });
          return;
        }
        this.pushList([mkChar(CAT.BGROUP, 123), cs, mkChar(CAT.EGROUP, 125)]);
        if (star) this.back(mkChar(CAT.OTHER, 42));
        coreDef.call(this, t);
        this.markFormat(name, before);
      });
    }
    // (\jobname: the document's own, where the host gives it)
    // (\value of a counter the renderer numbers, a figure's, an item's, a theorem's or a pseudocode line's, whose value here is stale: left as it stands, and
    //  so said, not read as 0)
    { const f = core("value");
      P.xprim("value", function (t) {
        const a = this.readArgRaw(), name = this.toks2str(a).trim();
        this.pushList([mkChar(CAT.BGROUP, 123), ...a, mkChar(CAT.EGROUP, 125)]);
        if (this.rendererCounts(name) || (this.counterReg(name) < 0 && name !== "page")) this.pushList([t], "back", { noexpand: true }); else f.call(this, t);
      }); }
    P.xprim("jobname", function () { this.pushList(this.str2toks(INPUT_JOB ?? "main")); });
    // SageTeX S1 (plan r4 sections 1-3): \sage{...} and \sageplot[opts][fmt]{...} are primitives here, so a macro that
    // expands to them reaches them in expansion order; each becomes one code-item marker (never executed here: the
    // page's executor runs the ordered items, with consent, in the runner). Code in verbatim, comments or false
    // conditional branches never reaches these.
    P.prim("sage", function () { const ap = this.placeOf(); this.item(Object.assign({ k: "sage", mode: "sage" }, this.readSageArg()), ap); });
    // PythonTeX (a): \py{expr}, an item; its saved result (str of the value) read back here as TeX, and
    // \printpythontex, what the last pyblock passed printed, by the results pass (plan r3.1)
    P.prim("py", function () { const ap = this.placeOf(); this.item(Object.assign({ k: "sage", mode: "py" }, this.readSageArg()), ap); });
    P.prim("printpythontex", function () { PY?.call(this); });
    // Magma (a Sagebrush extension, William Nov 10): \magma{expr}, an item (Magma prints it); magmablock and magmasilent
    // are code environments (VERBATIM)
    P.prim("magma", function () { const ap = this.placeOf(); this.item(Object.assign({ k: "sage", mode: "magma" }, this.readSageArg()), ap); });
    const ourMagma = this.getS("m:magma");
    P.prim("sageplot", function () {
      const ap = this.placeOf(), o1 = this.readOptRaw(); const o2 = o1 === null ? null : this.readOptRaw();
      const opts = [o1, o2].filter((o) => o !== null).map((o) => this.toks2str(o).trim());
      // (options are kept whole: over 1 KiB is an error, never a silent truncation; the correctness review S1E01-A2)
      const tooLong = opts.some((o) => o.length > 1024);
      const a = this.readSageArg();
      this.item(Object.assign({ k: "sage", mode: "plot", opts: tooLong ? [] : opts }, a, tooLong && !a.err ? { err: "optstoolong", code: undefined } : {}), ap);
    });
    // SageTeX commands this preview doesn't support: their arguments are consumed RAW here, never expanded, so a
    // \sage inside them can't become a hidden item (the correctness review S1E01-A3); a chip shows each one
    for (const [nm, nargs] of [["sagestr", 1], ["sagetexpause", 0], ["sagetexunpause", 0], ["sagetexindent", 1],
      // (PythonTeX's inline commands: the same "not run" chip; its code environments are shown as code)
      ["pyc", 1], ["pys", 1], ["pyb", 1]]) P.prim(nm, function () {
      for (let k = 0; k < nargs; k++) this.readArgRaw();
      this.mark({ k: "sageunsup", name: nm });
    });
    void PMARK;
    // (a note's [n] as a number: \footnotemark[\value{footnote}], \footnotetext[\m]; what isn't one as written)
    const INT = /^\s*[+-]?\d+\s*$/, noteNum = (m, o) => {
      if (!o) return "";
      // (\value or \arabic of a counter whose value is known here, \thefootnote too: not one the renderer numbers, but for
      //  the notes' own; [{3}] is 3)
      const s = m.toks2str(o), t0 = s.replace(/\\the((?:mp)?footnote)(?![A-Za-z@]) */g, "\\value{$1}").replace(/\\(?:value|arabic) *\{([^{}]*)\}/g, (x, c) => { c = c.trim(); const r = m.counterReg(c); return r < 0 || (m.rendererCounts(c) && !/^(mp)?footnote$/.test(c)) ? x : String(m.regGet(r)); }).replace(/^\{(.*)\}$/, "$1");
      if (INT.test(t0) || !o.some(isCs)) return t0;
      const end = m.csTok("sb:end"); m.pushList((t0 === s ? o : m.tokenizeString(t0)).concat(end));   // (not \relax: \numexpr takes it)
      const v = m.scanInt(); let t = m.nextRaw(); if (t === end) return String(v);
      while (t !== null && t !== end) t = m.nextRaw();
      return s;
    };
    // sectioning, captions and footnotes: the title/text is expanded as body text between two markers
    for (const [nm, ctr] of [["part", "part"], ["chapter", "chapter"], ["section", "section"], ["subsection", "subsection"], ["subsubsection", "subsubsection"],
      ["paragraph", "paragraph"], ["subparagraph", null], ["caption", null], ["footnote", null], ["footnotetext", null], ["thanks", null]]) {
      P.prim(nm, function (t) {
        // Inside parts, leave the item and its optional points for the exam renderer.
        if (nm === "part" && this.getS("sb:cls") === "exam" && this.groups.findLast((g) => g.env)?.env === "parts" && this.groups.some((g) => g.env === "questions")) return this.emit(t);
        if (DOC_NAMES?.first(this, nm, t)) return;
        // (\footnotetext has no starred form: a "*" is its text, as LaTeX reads it)
        const text = nm === "footnotetext", note = text || nm === "footnote";
        const s = text ? null : this.skipSpacesRaw(); const star = s === mkChar(CAT.OTHER, 42); if (!star && s !== null) this.back(s);
        const o = this.readOptRaw(), arg = this.readArgShortRaw();
        if (note) {
          const n = noteNum(this, o);
          if (!text && !INT.test(n)) this.stepCounterRef(this.getS("sb:mpfn") ?? nm);
          this.beginGroup("arg"); this.mark({ k: "sec", cmd: nm, star, short: n }); this.pushList(arg.concat([this.csTok("sb@eog")])); return;   // (a group, as below)
        }
        // (\frontmatter and \backmatter: a chapter there unnumbered, its counter not stepped (\thechapter and \ref
        //  follow), still in the contents; amsbook's are numbered; scrbook's reset the counters below them all the same)
        const cls = this.getS("sb:cls") ?? "", lvl = nm === "part" && !hasChapters(cls) ? 0 : LEVELS.indexOf(nm) - 1, dr = this.counterReg("secnumdepth");
        const nonum = nm === "chapter" && !star && cls !== "amsbook" && !!this.getS("sb:matter");
        // (past secnumdepth, not stepped either, as the renderer has it (beamer's sections are, and amsbook's chapters); a part is level 0 without chapters, else -1)
        const deep = lvl > -2 && dr >= 0 && lvl > this.regGet(dr) && cls !== "beamer" && !(cls === "amsbook" && nm === "chapter"), cr = ctr ? this.counterReg(ctr) : -1;
        if (cr >= 0 && !star && !nonum && !deep) this.stepCounterRef(ctr);
        else if (cr >= 0 && !star && nm === "chapter" && KOMA.test(cls)) { const v = this.regGet(cr); this.stepCounter(ctr); this.regSet(cr, v, true); }
        if (ctr) this.endMath();
        this.beginGroup("arg"); if (nm === "caption") this.top().caption = true;   // (the text is a group, as in LaTeX: what is defined in it ends with it)
        // (the short form, \section[short]{..}, as written: beamer's headlines show it)
        this.mark({ k: "sec", cmd: nm, star: star || (deep && nm === "part"), short: o ? this.toks2str(o) : null, ...(nonum ? { nonum } : {}) });
        this.pushList(arg.concat([this.csTok("sb@eog")]));
      });
    }
    P.prim("sb@eot", function () { this.mark({ k: "eot" }); });
    P.prim("sb@endsemi", function () { this.endGroup("semi"); });
    P.prim("sb@eog", function (t) {
      this.endMath(); const g = this.top();
      if (g?.kind === "arg" && g.after.length) {
        // (a caption is in boxes of its own: what is kept again stays in it too, to a depth no document reaches)
        const n = g.again || 0; if (n < (g.caption ? 8 : 1)) { this.pushList(this.reopen(g).concat([t])); Object.assign(this.top(), { again: n + 1, caption: g.caption }); return; }
        if (g.caption) g.after = [];
      }
      this.mark({ k: "eot" }); this.endGroup("arg"); });
    // (\footnotemark: the footnote counter stepped, in a minipage too, or its [n], a number, for the renderer to print)
    P.prim("footnotemark", function () {
      const o = this.readOptRaw(), n = noteNum(this, o);
      if (!o) this.stepCounterRef("footnote");
      this.emit(this.csTok("footnotemark")); if (o) this.pushList([mkChar(CAT.OTHER, 91), ...(INT.test(n) ? this.str2toks(n) : o), mkChar(CAT.OTHER, 93)]);
    });
    // (the matter switches, \sb@frontmatter...: \frontmatter and the others defined as them by the classes that have them
    //  only (documentclass), so a document's own \frontmatter elsewhere is its own. scrbook's sections have no chapter's
    //  number outside the main matter; memoir's front and back matter number no heading (secnumdepth -10), its main matter
    //  to \maxsecnumdepth, and its \backmatter counts figures and tables from 1)
    ["mainmatter", "frontmatter", "backmatter"].forEach((nm, v) => P.prim("sb@" + nm, function () {
      const cls = this.getS("sb:cls");
      this.setS("sb:matter", v, true); this.mark({ k: "ctr", name: "sb@matter", v });
      if (cls === "scrbook") this.defThe("sbpre", v ? "" : "\\thechapter.");
      if (cls === "memoir") {
        if (v < 2) { const s = this.skipSpacesRaw(); if (s !== mkChar(CAT.OTHER, 42) && s !== null) this.back(s); }
        this.setDepth(v ? -10 : this.getS("sb:maxnum") ?? 1);
        if (v > 1) this.pushList(this.tokenizeString("\\setcounter{figure}{0}\\setcounter{table}{0}"));
      }
    }));
    // memoir's \setsecnumdepth{subsection} and \maxsecnumdepth: secnumdepth now, and (the first in the preamble only) what
    //  \mainmatter sets it to
    for (const nm of ["setsecnumdepth", "maxsecnumdepth"]) P.prim("sb@" + nm, function () {
      const a = this.readArgString().trim(), d = a === "all" ? 5 : LEVELS.indexOf(a) - 1;
      if (nm[0] === "m" || !this.getS("sb:indoc")) this.setS("sb:maxnum", d, true);
      this.setDepth(d);
    });
    // \newtheorem{thm}[subsection]: the heading's counter steps with the theorem here too, so \thesubsection after it is its
    //  own; then on to the renderer
    P.prim("newtheorem", function (t) {
      const s = this.skipSpacesRaw(), star = s === mkChar(CAT.OTHER, 42); if (!star && s !== null) this.back(s);
      const a = this.expName(this.readArgRaw()), o = this.readOptRaw(), c = o && this.expName(o);
      if (SECTIONS.has(c)) this.setS("sb:th:" + a, c, true);
      if (o) this.pushList(this.str2toks("[" + c + "]"));
      this.pushArg(a); if (star) this.back(s);
      this.emit(t);
    });
    // \numberwithin: of a heading or the footnotes, \thesection too; then on to the renderer
    P.prim("sb@numberwithin", function () {
      const c = this.expName(this.readArgRaw()), w = this.expName(this.readArgRaw());
      if ((SECTIONS.has(c) || c === "footnote") && SECTIONS.has(w) && w !== "part") this.defThe(c, "\\the" + w + ".\\arabic{" + c + "}");
      this.emit(this.nwTok, true); this.pushArg(w); this.pushArg(c);
    });
    // \@startsection{name}{level}{indent}{beforeskip}{afterskip}{style}, as a class or a preamble defines a heading with
    // it (\renewcommand{\paragraph}{\@startsection{paragraph}{4}\z@{..}{-.5em}{\bfseries}}): a heading at its level, a
    // standard name's the renderer's own (its numbering), another's numbered by its own counter (\newcounter{hsec}), its
    // arabic value; numbered only to secnumdepth, and only then its counter stepped, as LaTeX's \@sect; the style set
    // on the title as LaTeX does, before it as a group (\textit takes all of it); its afterskip, expanded, not above
    // zero (-.5em, \z@, a macro for one) a run-in heading, else one of its own (one given by a length, \gap: the
    // renderer's to decide, which has the lengths' values)
    P.prim("@startsection", function () {
      const name = this.toks2str(this.readArgRaw()).trim(), level = parseInt(this.toks2str(this.readArgRaw()), 10);
      this.readArgRaw(); this.readArgRaw();
      const afterToks = this.readArgRaw(), style = this.readArgRaw();
      this.pushList([mkChar(CAT.BGROUP, 123)].concat(afterToks, [mkChar(CAT.EGROUP, 125)]));
      const gap = this.toks2str(this.readGroupExpanded()), after = gap.replace(/\s+/g, "");
      const own = LEVELS.indexOf(name) > 0, nm = own ? name : LEVELS[level < 0 ? 5 : level + 1] ?? "paragraph";
      const lead = /^[+]*(\d*[.,]?\d*)/.exec(after)[1];
      const runin = after.startsWith("-") || (after.startsWith("\\") ? false : !/[1-9]/.test(lead));
      const s = this.skipSpacesRaw(); const star = s === mkChar(CAT.OTHER, 42); if (!star && s !== null) this.back(s);
      const o = this.readOptRaw(), arg = this.readArgShortRaw();
      const dr = this.counterReg("secnumdepth"), depth = dr >= 0 ? this.regGet(dr) : 3, cr = this.counterReg(name);
      const numbered = !star && Number.isFinite(level) && level <= depth && cr >= 0;
      if (numbered) this.stepCounterRef(name);
      // (a counter of its own printed as LaTeX prints it, \the<counter>: \thesection.\arabic{exercise} is 1.1)
      const num = !own && numbered ? this.theText(name) : "";
      this.mark(Object.assign({ k: "sec", cmd: nm, star, short: o ? this.toks2str(o) : null, runin, ...(gap.includes("\\") ? { gap } : {}) }, own ? (Number.isFinite(level) ? { lvl: level } : {}) : { num }));
      const B = mkChar(CAT.BGROUP, 123), E = mkChar(CAT.EGROUP, 125);
      this.pushList([B].concat(style, [B], arg, [E, E, this.csTok("sb@eot")]));
    });
    // \@plus and \@minus, the kernel's words for glue (0pt \@plus 1pt), and \z@, its zero register: 0 and a marker,
    // \sb@zpt, that ends a number there (\ifnum\z@>1 is 0 > 1, \number\z@ 0) and that the renderer reads as pt after
    // a number (\kern\z@, \z@\@plus 1pt) and shows as nothing
    P.xprim("@plus", function () { this.pushList(this.str2toks("plus")); });
    P.xprim("@minus", function () { this.pushList(this.str2toks("minus")); });
    P.xprim("z@", function () { this.pushList(this.inNum ? [mkChar(CAT.OTHER, 48)] : [mkChar(CAT.OTHER, 48), this.csTok("sb@zpt")]); });
    // (hyperref's \hyperlink{name}, \hypertarget{name}, the kernel's \MakeLinkTarget*[prefix]{name}, needspace's and
    //  NFSS's \Needspace{len} and \fontencoding{enc}: their name or argument read as LaTeX reads it, before expansion
    //  (\hyperlink\key{Go}: \key is the name), the name then passed on in braces (\sb@hyperlink {abc}), the others gone)
    for (const nm of ["hyperlink", "hypertarget"]) P.prim(nm, function () {
      const a = this.readArgRaw(); this.pushList([this.csTok("sb@" + nm), mkChar(CAT.BGROUP, 123)].concat(a, [mkChar(CAT.EGROUP, 125)]));
    });
    P.prim("MakeLinkTarget", function () {
      const s = this.skipSpacesRaw(); const star = s === mkChar(CAT.OTHER, 42); if (!star && s !== null) this.back(s);
      this.readOptRaw(); const a = this.readArgRaw();
      if (star) this.pushList([this.csTok("sb@hypertarget"), mkChar(CAT.BGROUP, 123)].concat(a, [mkChar(CAT.EGROUP, 125), mkChar(CAT.BGROUP, 123), mkChar(CAT.EGROUP, 125)]));
    });
    for (const nm of ["Needspace", "needspace", "fontencoding"]) P.prim(nm, function () {
      const s = this.skipSpacesRaw(); if (s !== mkChar(CAT.OTHER, 42) && s !== null) this.back(s);
      this.readArgRaw();
    });
    // \g@addto@macro\cs{tokens} (or {\cs}{tokens}): the tokens added to the end of a macro without parameters, globally
    // (the kernel's); an undefined one starts empty; anything else (a primitive, a macro with parameters) left as it
    // was. Bounded as \AtBeginDocument's hook is.
    P.prim("g@addto@macro", function () {
      const c = this.readArgRaw(), a = this.readArgRaw(); const cs = c.length === 1 ? c[0] : null;
      if (cs === null || !isCs(cs)) return;
      const nm = this.intern.name(cs), m = this.getS("m:" + nm);
      const plain = m === undefined || (m.type === "macro" && !m.pre.length && !m.delims.length) || (m.type === "lmacro" && m.n === 0);
      if (!plain) return;
      const old = m ? m.body : [], n = old.length + a.length;
      if (n > this.limits.tokenList) throw new BoundError("E-BOUND-TOKENS");
      if (this.memBytes + n * 4 + 128 > this.limits.memBytes) throw new BoundError("E-BOUND-MEMORY");
      this.charge(n); this.reserve(n * 4 + 64);
      const { type, vh, ...rest } = m ?? { type: "macro", pre: [], delims: [], long: true, prot: false }; void vh;
      this.defineMacro(nm, meaning(type, Object.assign({}, rest, { body: old.concat(a) })), true);
    });
    // \@for\x:=list\do{body}, as the kernel's: the list one group: its braces off; its first token expanded once (a
    // macro holding the list, with its arguments: \lst,c is \lst's items and c); the body run for each comma-separated
    // item, \x defined as the item (one group: its braces off; spaces kept), and \x then \@nil, as the kernel leaves it;
    // an empty list, no run. The body kept once, as a macro of the loop's own, each run one call of it: a large body
    // costs its size once
    P.prim("@for", function () {
      const cs = this.nextRaw(); if (cs === null || !isCs(cs)) return;
      let l = [];
      for (let t = this.nextRaw(), d = 0; ; t = this.nextRaw()) {
        if (t === null) throw new BoundError("E-RUNAWAY-DEF");
        if (d === 0 && isCs(t) && this.intern.name(t) === "do") break;
        if (isB(t)) d++; else if (isE(t)) d--;
        l.push(t); this.charge(1);
      }
      const body = this.readArgRaw();
      if (l[0] === mkChar(CAT.OTHER, 58) && l[1] === mkChar(CAT.OTHER, 61)) l = l.slice(2);
      l = strip(l);
      // (a macro with an optional argument expands once to its look for a [, one item with what follows it: that is a copy
      //  of the macro here, as LaTeX's \\lst is, so that the loop's variable or its body can define \lst again)
      const m0 = l.length && isCs(l[0]) ? this.mean(l[0]) : null;
      if (m0?.type === "lmacro" && m0.dflt) { const nm = "\\" + this.intern.name(l[0]); this.setS("m:" + nm, m0, false); l = [this.csTok(nm)].concat(l.slice(1)); }
      else if (m0) {
        const end = this.csTok("sb@forend");
        this.pushList(l.concat([end])); this.nextXOnce();
        l = [];
        for (let t = this.nextRaw(); t !== end; t = this.nextRaw()) { if (t === null) throw new BoundError("E-RUNAWAY-DEF"); l.push(t); this.charge(1); }
      }
      if (!l.length) return;
      const items = commaParts(l);
      const n = this.getS("sb:forn") ?? 0; this.setS("sb:forn", n + 1, true);
      const bodyCs = this.csTok("sb@for@" + n);
      this.defineMacro("sb@for@" + n, meaning("macro", { pre: [], delims: [], body, long: true, prot: false }), false);
      const B = mkChar(CAT.BGROUP, 123), E = mkChar(CAT.EGROUP, 125), def = this.csTok("def");
      let size = 6; for (const it of items) size += it.length + 5;
      if (size > this.limits.tokenList) throw new BoundError("E-BOUND-TOKENS");
      this.charge(size); this.reserve(size * 4);
      const out = [];
      for (const it of items) { out.push(def, cs, B); for (const t of strip(it)) out.push(t); out.push(E, bodyCs); }
      out.push(def, cs, B, this.csTok("@nil"), E);
      this.pushList(out);
    });
    // \refstepcounter: the core's, and the counter's new value and its \the marked for the renderer, so a \label after it
    //  is that counter's, as LaTeX's \@currentlabel is (\theexercise, 1.1), not the section's before it
    // \stepcounter of a figure's, a table's, an equation's or a footnote's counter: the renderer's numbering steps with it,
    //  as LaTeX's does (a caption after \stepcounter{figure} is the next one; \thefigure in a \the reads it)
    { const f = core("stepcounter");
      P.prim("stepcounter", function (t) {
        const name = this.readArgString();
        if (this.lineCounter(name, true, 1)) return;
        // (a lazy-owned counter step must be diagnosed just as its set/add request, including in an input)
        if (name === LAZY_COUNTER) this.mark({ k: "ctrset", name });
        this.pushArg(name); f.call(this, t);
        if (STEP_FOLLOWED.has(name) && this.counterReg(name) >= 0) this.mark({ k: "ctrstep", name });
      }); }
    //  (a counter the renderer numbers itself, a section's, an item's, an equation's, is left to it, as before; so is one
    //  reset by such a counter other than a section's, [enumi] or [figure], whose value here doesn't follow the renderer's)
    { const f = core("refstepcounter");
      P.prim("refstepcounter", function (t) {
        const name = this.readArgString();
        if (this.lineCounter(name, true, 1)) return;
        // (a lazy-owned counter step must be diagnosed just as its set/add request, including in an input)
        if (name === LAZY_COUNTER) this.mark({ k: "ctrset", name });
        this.pushArg(name); f.call(this, t);
        if (name === "equation" && this.counterReg(name) >= 0) this.mark({ k: "ctrstep", name });
        if (!RENDER_OWNED.has(name) && this.counterReg(name) >= 0 && !this.resetByRenderer(name)) this.mark({ k: "rsc", name, num: this.theText(name) });
      }); }
    // \setcounter and \addtocounter: the core's, and the counter's new value marked for the renderer, whose own numbering
    // (sections, figures, tables, equations, footnotes, enumerate's items) follows it (the correctness review's fidelity digest, gap 1)
    for (const nm of ["setcounter", "addtocounter"]) {
      const f = core(nm);
      P.prim(nm, function (t) {
        const name = this.readArgString();
        if (nm === "setcounter" && name === "question" && this.getS("sb:cls") === "exam" && this.groups.at(-1)?.env === "questions" && this.counterReg(name) < 0) {
          this.pushList(this.readArgRaw().concat(this.csTok("relax"))); this.mark({ k: "ctr", name, v: this.scanInt() }); return;
        }
        if (this.lineCounter(name, nm === "addtocounter")) return;
        // (a lazy renderer may own this counter without the core having a register for it; retain the request)
        if (name === LAZY_COUNTER) this.mark({ k: "ctrset", name });
        // Beamer's theorem counter steps in the renderer. Pass additions as deltas, not stale totals.
        if (name === "theorem" && this.getS("sb:cls") === "beamer" && this.counterReg(name) < 0) {
          this.pushList(this.readArgRaw().concat(this.csTok("relax")));
          this.mark({ k: "ctr", name, v: this.scanInt(), add: nm === "addtocounter" });
          return;
        }
        // (a counter the machine doesn't have, a theorem's, which the renderer numbers (\newtheorem{claim}{Claim}): said as
        //  the core says it, and its value passed on, so \setcounter{claim}{4} makes the next claim 5)
        if (this.counterReg(name) < 0) {
          this.pushList(this.readArgRaw().concat(this.csTok("relax"))); const v = this.scanInt();
          this.d("E-NO-COUNTER"); this.mark({ k: "ctr", name, v, op: nm }); return;
        }
        const r = this.counterReg(name), was = this.regGet(r);
        this.pushArg(name); f.call(this, t);
        // (of a counter the renderer steps where the machine doesn't, a theorem's within the equations or an align's rows, or a title's notes: what was added)
        const add = (nm === "addtocounter" && STEP_FOLLOWED.has(name)) || undefined;
        if (name === "tocdepth") this.setS("sb:tocd", this.regGet(r), true);
        this.mark({ k: "ctr", name, v: this.regGet(r) - (add ? was : 0), add });
      });
    }
    // inline verbatim: the text is kept
    for (const nm of ["verb", "lstinline", "Verb"]) P.prim(nm, function () {
      // (from the file under any spent token list: \newcommand{\code}{\verb} then \code|x|, as LaTeX reads it; one still
      //  being read is an argument's, where \verb can't be)
      let k = this.stack.length - 1; while (k > 0 && this.stack[k].kind !== "file" && this.stack[k].i >= this.stack[k].toks.length) k--;
      const f = this.stack[k];
      if (!f || f.kind !== "file" || f.line === null) { this.d("E-VERB-IN-ARG"); return; }
      const L = f.line; let star = false;
      // (\verb |x|: the spaces after the control word are skipped, TeX's state S, so | is the delimiter)
      if (f.st === 2) while (L[f.li] === " " || L[f.li] === "\t") f.li++;
      if (L[f.li] === "*") { f.li++; star = true; }
      if (nm !== "verb" && L[f.li] === "[") { const e = L.indexOf("]", f.li); f.li = e < 0 ? L.length : e + 1; }
      const d = L[f.li]; const close = d === "{" ? "}" : d;
      const e = L.indexOf(close, f.li + 1);
      if (e < 0) { this.d("E-VERB-UNTERMINATED"); f.li = L.length; return; }
      const text = L.slice(f.li + 1, e);
      this.charge(Math.ceil((e - f.li) / 8)); f.li = e + 1; f.st = 1;
      this.mark({ k: "verb", text, star });
    });
    // short verbatim (#622: amsldoc's |\begin{aligned}| opened an environment that took the rest of the document): a
    // character made active as \verb with itself as the delimiter, by \MakeShortVerb (doc, shortvrb; its * read and shown as \verb, as the preview shows \verb*),
    // \DefineShortVerb (fancyvrb), or the class at \begin{document} (SHORTVERB_CLASSES), undone by \DeleteShortVerb and
    // \UndefineShortVerb. Global, as doc's are; "sv:<code>" is 1 while it is, kept with the catcode before ("svcat:<code>", stale once deleted: the next \MakeShortVerb sets it)
    // and the active character's meaning before (\sb@sv@<char>), both from the first \MakeShortVerb (a second mustn't
    // keep the short verb as the one to restore), and in "svchars" (for \index below; kept after \DeleteShortVerb, harmless there)
    const shortVerb = (m, cp) => {
      const ch = String.fromCodePoint(cp);
      if (m.getS("sv:" + cp) === undefined) {
        m.setS("svcat:" + cp, m.cat(cp), true); m.letTo(m.csTok("sb@sv@" + ch), m.csTok("\u0001" + ch), true);
        { const s = m.getS("svchars") ?? ""; if (!s.includes(ch)) m.setS("svchars", s + ch, true); }
      }
      m.setS("sv:" + cp, 1, true); m.setS("cat:" + cp, CAT.ACTIVE, true);
      m.letTo(m.csTok("\u0001" + ch), m.csTok("sb@shortverb"), true);
    };
    const shortVerbArg = (m) => {       // {\|} or \|: the character's code, or null
      const cs = m.csArg(); if (cs === null) return null;
      const ch = m.intern.name(cs);
      if ([...ch].length !== 1) { m.d("E-SHORTVERB-ARG"); return null; }
      return ch.codePointAt(0);
    };
    for (const nm of ["MakeShortVerb", "DefineShortVerb"]) P.prim(nm, function () {
      if (nm === "MakeShortVerb") { const s = this.skipSpacesRaw(); if (s !== null && s !== mkChar(CAT.OTHER, 42)) this.back(s); }
      else this.readOptRaw();
      const cp = shortVerbArg(this); if (cp !== null) shortVerb(this, cp);
    });
    for (const nm of ["DeleteShortVerb", "UndefineShortVerb"]) P.prim(nm, function () {
      const cp = shortVerbArg(this); if (cp === null || this.getS("sv:" + cp) === undefined) return;
      this.setS("cat:" + cp, this.getS("svcat:" + cp), true); this.setS("sv:" + cp, undefined, true);
      const ch = String.fromCodePoint(cp); this.letTo(this.csTok("\u0001" + ch), this.csTok("sb@sv@" + ch), true);
    });
    const verb = core("verb");
    P.prim("sb@shortverb", function (t) {
      const f = this.stack[this.stack.length - 1];
      // (in the source: \verb, with the reader put back on this character, its delimiter; in an argument, already
      //  tokens: to the same active character, stopping at a blank line, as \verb's text can't span one, or at the
      //  list's end: no bound of its own, as a list is at most limits.tokenList long)
      if (f && f.kind === "file" && f.line !== null) { f.li -= this.intern.name(t).length - 1; return verb.call(this); }
      const out = [];
      for (;;) {
        const u = this.nextRaw();
        if (u === null || u === t) break;
        if (isCs(u) && this.intern.name(u) === "par") { this.back(u); break; }
        out.push(u); this.charge(1);
      }
      this.mark({ k: "verb", text: this.toks2str(out) });
    });
    // \index and \glossary read their argument with the short verbatim characters as other characters, as LaTeX's
    // \@sanitize does (makeindex's "|" in \index{x|(}, amsldoc's first index entry, was a \verb to the end of the line
    // that took the closing brace); then the command and its argument go on as before (render.mjs GOBBLE drops them)
    // \url{address} and \href[options]{address}{text}, as hyperref and url read them: the address with %, #, &, ~, _, ^
    // and $ as other characters (a .bbl's doi:10.1000/a%2Fb kept, not a comment to the end of the line), read after the
    // spaces and comments before its brace (\href[page=2]% a note); hyperref's options dropped; then the command and its
    // address go on to the renderer as before. Defined only where LaTeX defines them: by \usepackage{url} (\url) or
    // {hyperref} (both), or a class that loads them (URL_CLASSES). There a .bbl's \providecommand\url and \href (apsrev's, whose
    // \endgroup closes the bibliography's group) leaves them, as LaTeX leaves the package's, and \ifdefined and \let
    // see them; elsewhere a document's own \url is its own, and the renderer draws \url and \href as before
    const URL_CPS = [37, 35, 38, 126, 95, 94, 36], braced = (a) => [mkChar(CAT.BGROUP, 123), ...a, mkChar(CAT.EGROUP, 125)];
    const hyper = (m) => ["hyperref", "bookmark"].some((p) => m.getS("ld:pkg:" + p) || m.getS("ldu:pkg:" + p));
    const obey = (m) => /\bobeyspaces\b/.test([m.passed("url", m.getS("sb:urlopt")), ...(m.getS("opt:cls")?.data ?? []).map((o) => m.toks2str(o))].join()), coreEdef = core("edef"), coreDef1 = core("def");
    const hashes = (a) => { let h = false; return a.filter((x) => { const q = !isCs(x) && codeOf(x) === 35; h = q && !h; return h || !q; }); };   // ("##" is one)
    // (nm's address, read; null when there is none. \url's, \href's and \nolinkurl's: tokens. The rest, url's own (\path):
    //  the text as written, "\" an ordinary character too, its spaces dropped but for url's obeyspaces)
    const readUrl = (m, nm) => {
      const raw = !/^(url|href|nolinkurl)$/.test(nm), b = m.skipSpacesRaw(); if (b === null) return null;
      const text = (s) => [...s.replace(/\s/g, obey(m) ? " " : "")].map((c) => c === " " ? SPACE_TOK : mkChar(CAT.OTHER, c.codePointAt(0)));
      if (b !== mkChar(CAT.BGROUP, 123)) {
        const s = raw || (nm === "url" && !hyper(m)) ? m.urlBetween(b, nm) : null; if (s === null) m.back(b);
        return s === null ? null : text(s);
      }
      // (the characters' categories set in a group of their own, so what is around keeps its own)
      const p = m.prefix; m.prefix = 0; m.beginGroup("url"); for (const cp of raw ? [...URL_CPS, 92] : URL_CPS) m.setS("cat:" + cp, CAT.OTHER);
      m.back(b); const arg = m.readArgRaw(); m.endGroup("url"); m.prefix = p;
      if (raw) return text(m.toks2str(arg));
      // (\nolinkurl's expanded, then its spaces dropped too, and \_ and \% without the "\", as the renderer has \url's)
      if (nm !== "nolinkurl") return arg;
      m.prefix = 0; m.beginGroup("url"); m.pushList([m.csTok("sb@url"), ...braced(hashes(arg).map((x) => isCs(x) ? /^[#%&_~$\\]$/.test(m.intern.name(x)) ? mkChar(CAT.OTHER, m.intern.name(x).charCodeAt(0)) : x : codeOf(x) === 35 ? mkChar(CAT.OTHER, 35) : x))]);
      coreEdef.call(m); const d = m.getS("m:sb@url").body; m.endGroup("url"); return obey(m) ? d : d.filter((x) => x !== SPACE_TOK);
    };
    const urlPrim = (nm) => function (t) {
      if (nm === "href") this.readOptRaw();
      const a = readUrl(this, nm); this.emit(nm === "nolinkurl" ? this.csTok(nm) : t); if (a) this.pushList(braced(a));
    };
    // (\path{src/a_b.c}, and \Url, which ends the group its command began: drawn as \nolinkurl's)
    const pathPrim = (nm, end) => function (t) {
      const a = readUrl(this, nm); this.emit(a ? this.csTok("nolinkurl") : t);
      this.pushList([...(a ? braced(a) : []), ...end.map((n) => this.csTok(n))]);
    };
    // (url's \url|address|, between two of one character, as \verb's: the address, as written, where the second is on the
    //  same line, or in the same argument; else null, and nothing is read. \url's not "[", \renewrobustcmd\url[1]'s, nor an
    //  address with braces; \path's not "(", "[" or a letter beside TikZ, \tikz\path (0,0)'s)
    P.urlBetween = function (b, nm) {
      const f = this.stack[this.stack.length - 1], own = nm !== "url", w = isCs(b) ? this.intern.name(b) : "";
      const c = !isCs(b) ? String.fromCodePoint(codeOf(b)) : w[0] === "\u0001" ? w.slice(1) : "";
      if (!c || !own && (catOf(b) !== CAT.OTHER || c === "[") || nm === "path" && /[([a-z]/i.test(c) && this.getS("ld:pkg:tikz")) return null;
      if (f?.kind !== "file") {
        let k = f ? f.i : 0, d = 0; const ts = f?.toks ?? [];
        for (; k < ts.length && d >= 0 && (d || ts[k] !== b); k++) if (!isCs(ts[k])) d += catOf(ts[k]) === CAT.BGROUP ? 1 : catOf(ts[k]) === CAT.EGROUP ? -1 : 0;
        if (k >= ts.length || d < 0) return null;
        const out = this.toks2str(ts.slice(f.i, k)); this.charge(k - f.i); f.i = k + 1; return out;
      }
      const end = f.line ? f.line.indexOf(c, f.li) : -1, out = end < 0 ? "" : f.line.slice(f.li, end); if (end < 0 || !own && /[{}]/.test(out)) return null;
      this.charge(out.length); this.countSrc(f, end); f.li = end + 1; f.st = 1;
      return out;
    };
    const URL_FNS = { url: urlPrim("url"), href: urlPrim("href"), nolinkurl: urlPrim("nolinkurl"), path: pathPrim("path", []), Url: pathPrim("Url", ["endgroup"]),
      // (\urldef{\x}\url{address}: \x, that command with the address, hyperref's own expanded there, url's as written;
      //  \DeclareUrlCommand\x{style}: a \path of its own)
      urldef(t) {
        const [cs] = this.readArgRaw(), [u] = this.readArgRaw(); if (!cs || !isCs(cs) || !u) return;
        const own = hyper(this) && isCs(u) && this.mean(u)?.type === "prim" && /^(url|nolinkurl)$/.test(this.mean(u).name), a = readUrl(this, own ? "nolinkurl" : "urldef");
        if (!a) { this.emit(t); return; }
        this.pushList([cs, ...braced([u, ...braced(own ? a : hashes(a))])]); coreDef1.call(this);
      },
      DeclareUrlCommand() { const [cs] = this.readArgRaw(), style = this.readArgRaw(); if (cs && isCs(cs)) { this.pushList([cs, ...braced([this.csTok("begingroup"), ...style, this.csTok("Url")])]); coreDef1.call(this); } } };
    // (who defines them, as pdflatex reports \ifdefined\href and \ifdefined\url just after loading each: classes that load
    //  hyperref themselves (beamer, acmart, revtex, mnras, AASTeX) give both; achemso loads url (llncs's own \\url reads
    //  % as a comment, so it isn't this one); among packages,
    //  hyperref and doi give both, and url, xurl, biblatex and uri give \url)
    const urlOwners = (table, name) => table.find(([re]) => re.test(name))?.[1] ?? null;
    // (the package's or class's: each defined once, as a global meaning, unless the document defined its own first)
    //  (or over a package file's own, \providecommand's fallback: those in over)
    // (hyperref and url as loaded by a class or package that loads them itself ("ldu:", apart from loadOwner's "ld:", whose
    //  registered commands are still to come with implied.mjs's table)
    P.urlLoads = function (table, name) { for (const p of table.find(([re]) => re.test(name))?.[2] ?? []) this.setS("ldu:pkg:" + p, 1, true); };
    P.defineUrl = function (names, over) { for (const nm of names) if (this.getS("m:" + nm) === undefined || over?.has(nm)) { this.setS("m:" + nm, meaning("prim", { name: nm, fn: URL_FNS[nm] }), true); over?.delete(nm); } };
    for (const nm of ["index", "glossary"]) P.prim(nm, function (t) {
      const cps = [...(this.getS("svchars") ?? "")].map((c) => c.codePointAt(0));
      const saved = cps.map((cp) => this.cat(cp)); for (const cp of cps) this.setS("cat:" + cp, CAT.OTHER, true);
      let arg; try { arg = this.readArgRaw(); } finally { cps.forEach((cp, k) => this.setS("cat:" + cp, saved[k], true)); }
      this.emit(t); this.pushList([mkChar(CAT.BGROUP, 123), ...arg, mkChar(CAT.EGROUP, 125)]);
    });
    // \bibliography{refs} reads \jobname.bbl, as LaTeX's does: the thebibliography BibTeX wrote beside the .tex, read
    // as \input reads it (asked of the host by name, never fetched here). Without one, or before the host has read it,
    // the command and its argument go on as before (render.mjs: the placeholder saying BibTeX is not run)
    // (and each .bib it names, asked of the host too: with no .bbl, inputs.ts makes the .bbl from them, plain's style)
    P.prim("bibliography", function (t) {
      const arg = this.readArgRaw();
      if (INPUT_JOB && INPUT_RESOLVE) {
        const name = INPUT_JOB + ".bbl";
        this.mark({ k: "inref", name });
        // (each name's .bib asked for, up to BIB_NAMES, the host's own bound on the files it reads (inputs.ts INPUT_BOUNDS.files);
        //  past it, said, never dropped unseen)
        const bibs = this.toks2str(arg).split(",").map((x) => x.trim()).filter(Boolean);
        for (const b of bibs.slice(0, BIB_NAMES)) this.mark({ k: "inref", name: /\.bib$/i.test(b) ? b : b + ".bib" });
        if (bibs.length > BIB_NAMES) this.mark({ k: "err", code: "input", name: bibs[BIB_NAMES] + (bibs.length > BIB_NAMES + 1 ? " and " + (bibs.length - BIB_NAMES - 1) + " more" : ""), text: "past the " + BIB_NAMES + " files the preview reads" });
        const r = INPUT_RESOLVE(name);
        if (r && r.key && this.files.has(r.key) && this.stack.filter((f) => f.kind === "file").length <= INPUT_NEST) { this.openFile(r.key); return; }
      }
      this.emit(t); this.pushList([mkChar(CAT.BGROUP, 123), ...arg, mkChar(CAT.EGROUP, 125)]);
    });
    // (OWNED's names, taken out of the names every document has)
    this.lent = new Map();
    for (const [, ...l] of OWNED) for (const x of l) { const nm = x.replace("!", ""), k = "m:" + nm; if (!this.lent.has(nm)) this.lent.set(nm, this.A.get(k)); this.A = this.A.delete(k); }
    // (the classes that make "|" (and l3doc also '"') short verbatim at \begin{document})
    P.shortVerbAtBegin = (cls) => { for (const ch of SHORTVERB_CLASSES.get(cls) ?? "") shortVerb(this, ch.codePointAt(0)); };
  }
}
const SHORTVERB_CLASSES = new Map([["amsldoc", "|"], ["ltxdoc", "|"], ["l3doc", '"|']]);
