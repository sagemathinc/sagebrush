// The demo pipeline: text -> D4 expansion (cold, or incremental from the previous version) -> events -> HTML chunks.
// Used by the Web Worker (worker.mjs) and by the node CLI (tools/render-file.mjs).
import { coldRun, coldSteps, incrementalSteps, whole } from "./incremental-demo.mjs";
import { renderSteps, starter, installStale, algorithms, docNames, frontmatter } from "./render.mjs";
import { setPosEpoch, world, setInputResolver, setPyResults, Machine, BoundError, setLocalSty, localStyRead, newClock, setClock, clockMoved, INTERNALS, hasInternals } from "./demo-machine.mjs";
import { itemOf, itemKey, isPy, isCodeEnv, STALE_TITLE } from "./sagetex.mjs";

const LIMITS = { B0: 1e8, B1: 5e7, k: 1e6, ku: 1e6, safetyWork: Infinity };   // bounded: a runaway document stops with a bound error
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

export function diffEdit(a, b) {   // the single edit turning a into b (common prefix and suffix), or null if equal
  if (a === b) return null;
  let p = 0; const n = Math.min(a.length, b.length);
  while (p < n && a.charCodeAt(p) === b.charCodeAt(p)) p++;
  let s = 0;
  while (s < n - p && a.charCodeAt(a.length - 1 - s) === b.charCodeAt(b.length - 1 - s)) s++;
  return { start: p, end: a.length - s, text: b.slice(p, b.length - s) };
}

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// (a cheap fingerprint of an included file's text, for noticing that it changed)
function hash32(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16); }

// A result that needs beamer's code (needBeamer: engine/beamer.mjs, the worker's chunk of its own): load() it, then
// again(), the same text rendered with it. If it can't be loaded, the result without it, saying why at its top and that
// a reload tries again (a browser keeps a module that failed to load as failed: the correctness review, #637)
// (a source that declares beamer or exam as its first content, read from its first KiB only (the coordinator's ruling on
//  the hardening review's BEAMER641-DECL-1 and the correctness review's BEAMER641-SCAN-1): blank and % lines skipped, and \RequirePackage[..]{..}
//  and \PassOptionsToClass{..}{..} lines; then \documentclass at a line's start, its class exactly beamer or exam. Not a
//  declaration quoted or stored before (a \verb, a verbatim, a macro's body) or after a \\: false, as is anything
//  else, and needBeamer or needExam finds those (an overlay command, an \input). Each pattern's repeats don't overlap, on 1 KiB)
const SKIP = /[ \t\r\ufeff]*(?:%[^\n]*)?\n|[ \t]*\\(?:RequirePackage|PassOptionsToClass)[ \t]*(?:\[[^\]\n]*\][ \t]*)?\{[^}\n]*\}(?:\{[^}\n]*\})?[ \t]*(?:%[^\n]*)?\n/y;
const DECL = /[ \t\ufeff]*\\documentclass[ \t]*(?:\[[^\]]*\][ \t]*)?\{(beamer|exam)\}/y;
function declaredClass(text) {
  const head = text.slice(0, 1024);
  let p = 0;
  for (SKIP.lastIndex = 0; SKIP.test(head); ) p = SKIP.lastIndex;
  DECL.lastIndex = p;
  return DECL.exec(head)?.[1];
}
export const declaresBeamer = (text) => declaredClass(text) === "beamer";
export const declaresExam = (text) => declaredClass(text) === "exam";
// A package declaration in the first KiB is a hint. A package reached later or by expansion sets needBoxes.
export function declaresBoxes(text) {
  const head = text.slice(0, 1024).replace(/%[^\n]*/g, "").split("\\begin{document}")[0];
  for (const m of head.matchAll(/(?:^|\})[ \t]*\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)(?=\})/gm)) {
    if (m[1].split(",").some((s) => /^(tcolorbox|framed)$/.test(s.trim()))) return true;
  }
  return false;
}
// (load(), once: the same promise for every caller, a failed one too)
export function once(load) { let p = null; return () => (p ??= load()); }
export const withBeamer = async (r, load, again) => (r.needBeamer ? withChunk(r, "Beamer's slides", "beamer", load, again) : r);
/** The same for the figures' code (engine/figures.mjs, TikZ's drawing): a result that needs it (needFigures). */
export const withFigures = async (r, load, again) => (r.needFigures ? withChunk(r, "TikZ's pictures", "figures", load, again) : r);
/** The same for geometry's options (engine/geometry.mjs, the page's margins): a result that needs it (needGeometry). */
export const withGeometry = async (r, load, again) => (r.needGeometry ? withChunk(r, "geometry's page", "geometry", load, again) : r);
/** The same for the lists' code (engine/lists.mjs): a result that needs it (needLists). */
export const withLists = async (r, load, again) => (r.needLists ? withChunk(r, "The lists and counters", "lists", load, again) : r);
/** The same for natbib's citations (engine/natbib.mjs): a result that needs it (needNatbib). */
export const withNatbib = async (r, load, again) => (r.needNatbib ? withChunk(r, "natbib's citations", "natbib", load, again) : r);
// (a document that loads geometry in its first 4,096 characters: its chunk fetched before the first render, so the
//  first paint has the page; one this misses is needGeometry's, one render later. Read as TeX reads it, left to
//  right: \verb's text dropped (\verb*'s too, spaces before its delimiter, any character: a * or a letter after the
//  star; a % in the text is its own), and a comment (a % not escaped) with its line end, so a declaration over lines is
//  one; then \usepackage or \RequirePackage, its options, and geometry exactly among its names)
const PKG_DECL = /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)?\{([^}]*)\}/g;
export const declaresGeometry = (text) => declaresPkg(text, "geometry");
// (natbib by \usepackage, or by a class that cites with it: aastex, elsarticle, REVTeX, acmart)
export const declaresNatbib = (text) => declaresPkg(text, "natbib", /\\documentclass\s*(?:\[[^\]]*\]\s*)?\{\s*(?:aastex\w*|elsarticle|revtex4(?:-[12])?|acmart)\s*\}/);
/** The same for the lists' code (engine/lists.mjs): enumitem, enumerate, calc, or mathtools, which loads calc. */
export const declaresLists = (text) => ["enumitem", "enumerate", "calc", "mathtools"].some((n) => declaresPkg(text, n))
  || /\\(?:(?:number|counter)within|(?:re)?newcommand\*?\s*\{?\s*\\(?:the|label)|numexpr|value|captionof|addcontentsline|def\\p@)|\{subequations\}/.test(text);
/** The same for LaTeX's own programming commands (engine/internals.mjs): one of their names in the text. */
export const declaresInternals = (text) => new RegExp("\\\\(?:mainmatter|frontmatter|" + INTERNALS.join("|") + ")").test(text);
function declaresPkg(text, name, cls) {
  const head = text.slice(0, 4096).replace(/\\verb(?![a-zA-Z])\*?[ \t]*(\S)[^\n]*?\1|(\\[^])|%[^\n]*(?:\n[ \t]*)?/g, "$2");
  for (const m of head.matchAll(PKG_DECL)) if (m[1].split(",").some((n) => n.trim() === name)) return true;
  return !!cls && cls.test(head);
}
/** The same for the journal abbreviations (engine/journals.mjs, \apj's text): a result that needs it (needJournals). */
export const withJournals = async (r, load, again) => (r.needJournals ? withChunk(r, "the journal abbreviations", "journals", load, again) : r);
// (a document whose text has a tikzpicture: the figures' chunk fetched before its first render, as a declared beamer
//  class is; a picture this doesn't see (in an \input, made by a macro) is needFigures', after one render.  Not one
//  after a % on its line, a comment's (#18030: a commented-out picture fetched the chunk for nothing); \% is a percent
//  sign, \\% a line break and then a comment.  Only a hint: a picture it misses is needFigures', one render later.
//  Each line is scanned once, however many pictures it has)
export const declaresFigures = (text) => has(text, "\\begin{tikzpicture}") || has(text, "\\begin{picture}");
// (TeX programming, engine/programming.mjs, a lazy chunk: what ifthen or etoolbox loaded asks for, or one of these names read
//  anywhere, LaTeX's scratch counters among them: in a number or a test (\ifdefined\newtoks) they leave no trace of their own)
const SCRATCH = ["@tempcnta", "@tempcntb", "count@", "@ne", "tw@", "thr@@", "m@ne"], PROGRAMMING = ["ifmmode", "ensuremath", "newcount", "newtoks", "loop", "uppercase", "lowercase", "MakeUppercase", "MakeLowercase"];
// (and TeX's own numbers and comparisons there)
const NUMBERS = "[A-Za-z]*(?:penalty|tolerance|badness)|ifdim|pdfstrcmp|looseness|hangafter", IS_NUMBER = new RegExp("^(?:" + NUMBERS + ")$");
export const declaresProgramming = (text) => declaresPkg(text, "ifthen") || declaresPkg(text, "etoolbox") || new RegExp("\\\\(?:" + PROGRAMMING.concat(SCRATCH, NUMBERS).join("|") + ")(?![A-Za-z])").test(text);
let programming = false;
export function installProgramming(m) { m.install(Machine.prototype); programming = true; }
function wantsProgramming(events, intern) {
  // (\loop, a name documents give their own macros, only where it is run and undefined)
  const loop = intern.ids.has("loop") ? intern.tok("loop") : null;
  return PROGRAMMING.concat(SCRATCH).some((n) => n !== "loop" && intern.ids.has(n)) || intern.names.some((n) => IS_NUMBER.test(n)) || events.some((e) => typeof e === "number" ? e === loop : e.k === "pkg" && e.names.some((n) => /^(ifthen|etoolbox)$/.test(n)));
}
// (the same for the tables' chunk: a tabular, tabular*, tabularx or longtable written in the document's body, not in a
//  comment, a \verb or a verbatim listing. A preamble's macro may never be used: a table it makes is needTables', one render later)
export const declaresTables = (text) => {
  const re = /\\begin\{(?:(tabular[*x]?|longtable)|([vV]erbatim\*?|lstlisting|comment))\}|\\verb\*?([^A-Za-z\s*])|\\[^]|%.*/g;
  re.lastIndex = Math.max(0, text.indexOf("\\begin{document}"));
  for (let m; (m = re.exec(text)); ) {
    if (m[1]) return true;
    const e = m[2] ? text.indexOf("\\end{" + m[2] + "}", re.lastIndex) : m[3] ? text.indexOf(m[3], re.lastIndex) : re.lastIndex;
    if (e < 0) { if (m[2]) return false; } else re.lastIndex = m[3] ? e + 1 : e;
  }
  return false;
};
// (and the lengths': a length made, an expression or a bare TeX space)
export const declaresLengths = (text) => /\\(?:new(?:length|dimen|skip)|(?:dim|glue)expr|[hv]skip|kern|(?:par|make|frame|raise|s|save|use)box|symbol|char)(?![A-Za-z@])/.test(text);
/** The same for cleveref's and \nameref's texts and footnotes' own formats (engine/refnames.mjs), and for how code items are shown (sageshow.mjs). */
export const declaresRefNames = (text) => /\\(?:[cC]ref|nameref|the(?:mp)?footnote)(?![A-Za-z])/.test(text);
export const declaresSage = (text) => /\\(?:begin *\{)?(?:sage|py|magma)/.test(text);
function has(text, begin) {
  let start = 0, end = -1, scanned = 0, slashes = 0;
  for (let i = text.indexOf(begin); i >= 0; ) {
    if (i > end) { // (one on a new line: that line's bounds, its scan from its start)
      start = text.lastIndexOf("\n", i - 1) + 1;
      end = text.indexOf("\n", i);
      if (end < 0) end = text.length;
      scanned = start; slashes = 0;
    }
    let comment = false;
    for (; scanned < i; scanned++) {
      const c = text.charCodeAt(scanned);
      if (c === 37 && slashes % 2 === 0) { comment = true; break; } // an unescaped %
      slashes = c === 92 ? slashes + 1 : 0;
    }
    if (!comment) return true;
    i = text.indexOf(begin, end); // (the rest of this line is the comment's)
  }
  return false;
}
/** The same for the math fix-ups (engine/mathfix.mjs): a result that needs them (needMath), after every chunk that can make a formula. */
export const withMath = async (r, load, again) => (r.needMath ? withChunk(r, "The math fix-ups", "mathfix", load, again) : r);
// (a document whose text uses a command or column specification the fix-ups are for, or has a tabular (it may be in a
//  formula; the chunk is small): their chunk fetched before its
//  first render, as a declared beamer class is, so its formulas aren't drawn red first; any other is needMath's, after
//  one render. A cheap look, not a parse: a match in a comment only fetches it early)
const MATH_FIX = /\\(?:ensuremath|mathds|mathbbm|Tilde|normalfont|xspace|intertext|shortintertext|DeclareMathSymbol|toprule|midrule|bottomrule|[dp]?dv|dd|comm|expval|qty|textsc|nicefrac)(?![A-Za-z@])|\\mbox\s*\{[^}]*\$|\\begin\s*\{array\}\s*\{[^}]*[@!<>*]|\\begin\s*\{tabular/;
export const declaresMath = (text) => MATH_FIX.test(text);
/** The same for journal classes' front matter (engine/frontmatter.mjs): a result that needs it (needFrontmatter). */
export const withFrontmatter = async (r, load, again) => (r.needFrontmatter ? withChunk(r, "The journal class's title block", "frontmatter", load, again) : r);
// (a document whose \documentclass is one of those classes: the chunk fetched before its first render, as beamer's is)
//  (comments dropped first: a commented-out \documentclass declares nothing)
export const declaresFrontmatter = (text) => /\\documentclass\s*(?:\[[^\]]*\])?\s*\{\s*(?:revtex4-[12]|aastex\d*|elsarticle|IEEEtran)\s*\}/.test(text.slice(0, 20000).replace(/(^|[^\\])((?:\\\\)*)%.*$/gm, "$1$2"));
/** The same for PythonTeX's results pass (engine/pythontex.mjs): a result that needs it (needPy). */
export const withPythontex = async (r, load, again) => (r.needPy ? withChunk(r, "PythonTeX's results", "pythontex", load, again) : r);
// (a chunk that failed to load: its notice at the front and its problem, once, on this result and on every result the
//  same update renders again after it, another chunk's rerender included (Codex on #18025: a figures' rerender lost a
//  failed beamer's notice; a PythonTeX one, a failed figures' notice))
function noteFailed(r, f) {
  if (r.problems.some((p) => p.kind === f.kind && p.at === -1)) return r;
  r.chunks.unshift(f.html); r.chunkPos.unshift(-1); r.problems.push({ kind: f.kind, name: f.why, at: -1 });
  return r;
}
async function withChunk(r, what, kind, load, again) {
  const failed = r.failed || [];
  try { await load(); } catch (e) {
    const why = String((e && e.message) || e).slice(0, 200);
    const f = { kind, why, html: '<div class="bounderr">' + what + " could not be loaded (" + escHtml(why) + "); reload the page to try again. The preview shows the document without them.</div>" };
    r.failed = [...failed, f];
    return noteFailed(r, f);
  }
  const r2 = again();
  if (r2 && typeof r2 === "object" && failed.length) { r2.failed = failed; for (const f of failed) noteFailed(r2, f); }
  return r2;
}
/** Every chunk a result needs, in the one order that loses nothing: beamer's (the class decides the rest), a journal
 *  class's front matter (the class decides it; it makes no result or picture), algorithms (definitions can change the items), PythonTeX's results pass (a result can make a table or a picture), exam's questions, boxes, the tables', the lengths', then the
 *  figures' (TikZ's drawing; nothing it draws makes a result or a class), natbib's, the references' names, then the math fix-ups', then geometry's
 *  and the journals'. Each loads once and renders the same text again (again()); a failed one's notice stays on what follows. */
// (whether the document needs the names chunk, docnames.mjs: it uses \figurename or its like or \sectionautorefname, loads
//  babel, gives the caption package a name=, or has \autoref and a name of its own, hyperref's next choice: \lemmaname)
const DOC_NAME = /^(?:(?:contents|ref|bib|figure|table|part|chapter|appendix|abstract|proof|listfigure|listtable|index)name|.+autorefname)$/;
const wantsNames = (I, events, texts) => (I.names.some((x) => DOC_NAME.test(x)) || events.some((e) => e.k === "pkg" && (e.names.includes("babel") || (e.names.some((x) => /^(sub)?caption$/.test(x)) && texts.some((t) => /name\s*=/.test(t)))) || (e.k === "ref" && e.cmd === "autoref" && texts.some((t) => /\\(?:(?:new|renew|provide)command\*?\s*\{?|[gx]?def\s*)\\[A-Za-z@]+name(?![A-Za-z@])/.test(t)))));
export async function withChunks(r, {
  beamer,
  frontmatter,
  pythontex,
  algorithms: loadAlgorithms,
  exam,
  boxes,
  programming: loadProgramming,
  tables,
  lengths,
  figures,
  geometry,
  journals,
  lists,
  internals,
  docnames,
  math,
  natbib,
  sageshow,
  refnames,
}, again) {
  // (LaTeX's own programming commands before all others: a definition they make can use any of those; and once more after the
  //  chunks that make definitions)
  const kernel = async () => { if (r && r.needInternals && internals && !r.failed?.some((f) => f.kind === "internals")) r = await withChunk(r, "LaTeX's programming commands", "internals", internals, again); };
  await kernel();
  // (programming first: it can choose the packages, or make anything else)
  if (r && r.needProgramming && loadProgramming) r = await withChunk(r, "TeX programming (counters, loops, tests)", "programming", loadProgramming, again);
  await kernel();
  r = await withBeamer(r, beamer, again);
  // (again after the pseudocode, whose commands can decide what the document loads)
  const names = async () => { if (r && r.needDocNames && docnames) r = await withChunk(r, "The names of figures, tables and sections", "docnames", docnames, again); };
  await names();
  if (r && r.needFrontmatter && frontmatter) r = await withFrontmatter(r, frontmatter, again);
  if (r && r.needAlgorithms && loadAlgorithms) r = await withChunk(r, "Algorithms", "algorithms", loadAlgorithms, again);
  if (r && r.needLists && lists) r = await withLists(r, lists, again);
  await names();
  // (before PythonTeX's pass, which reads the results' states)
  if (r && r.needSageShow && sageshow) r = await withChunk(r, "The code's results", "sageshow", sageshow, again);
  if (r && r.needPy) r = await withPythontex(r, pythontex, again);
  if (r && r.needExam) r = await withChunk(r, "Exam questions", "exam", exam, again);
  // (the boxes' before the tables' and the figures': its definitions expand the text again)
  if (r && r.needBoxes) r = await withChunk(r, "LaTeX boxes", "boxes", boxes, again);
  await kernel();
  // (the tables' before the figures': a cell can hold a picture)
  if (r && r.needTables && tables) r = await withChunk(r, "The tables", "tables", tables, again);
  if (r && r.needLengths && lengths) r = await withChunk(r, "The document's lengths", "lengths", lengths, again);
  if (r && r.needFigures) r = await withFigures(r, figures, again);
  if (r && r.needNatbib && natbib) r = await withNatbib(r, natbib, again);
  if (r && r.needRefNames && refnames) r = await withChunk(r, "The references' names and footnotes' marks", "refnames", refnames, again);
  // (the math fix-ups after those: a formula another chunk's code makes is fixed too, and they make nothing the others need)
  if (r && r.needMath && math) r = await withMath(r, math, again);
  // (geometry's and the journals' text last: neither changes anything the others decide)
  if (r && r.needGeometry && geometry) r = await withGeometry(r, geometry, again);
  return r && r.needJournals && journals ? withJournals(r, journals, again) : r;
}

// PythonTeX (a): the results pass, a lazy chunk (engine/pythontex.mjs), installed by the host; until it is, a
// document with a PythonTeX result to read back is marked needPy, and the host renders it again once it is
let resultsPass = null;
export function installPythontex(m) {
  resultsPass = m.install(Machine, { BoundError, isCodeEnv, setPyResults, itemOf, itemKey, installStale, STALE_TITLE,
    coldRun: (files) => coldRun(files, "main.tex", { limits: LIMITS, Tmin: 1500 }) });
}

// (a text this long keeps places in its page for the next edit: engine/redraw.mjs)
const KEEP_FROM = 100000;
export const declaresRedraw = (text) => text.length >= KEEP_FROM;
export class Engine {
  constructor(opts = {}) { this.opts = opts; this.prev = null; this.text = null; this.epoch = 0; this.inputs = null; this.inputsKey = ""; }
  // sage: SageTeX S1's item states from the page's executor ({states}); kept until the next one is given
  // inputs: the files \input and \include read ({files: Map key -> text, resolve(name) -> {key} | {why}, jobname}, the host's:
  // the page's from the workspace, the CLI's from its folder); kept until the next is given; when they change, the
  // document is expanded again from the start (an included file's macros apply everywhere after it)
  // again: this call is update's own, the second run below
  update(text, opts) { this.running?.drop(); return whole(this.steps(text, opts)); }
  // the same in steps, for a long document: {step(ms), drop()}, engine/redraw.mjs. step: about ms of it, then {done: false,
  // at, chunks?} (chunks: the first pages, once, before the rest is known) or {done: true, result}; drop: the engine as
  // before. Without that chunk, or for a short document, the first step is all of it.
  start(text, opts) {
    this.running?.drop();
    return starter && text.length >= (this.opts.keepFrom ?? KEEP_FROM) ? starter(this, text, opts) : { step: () => ({ done: true, result: this.update(text, opts) }), drop() {} };
  }
  world(a) { docNames?.setKinds(this.kinds); return world(a); }
  // (the chunks a page asks for that its renderer doesn't know of; one that came while it was read, in steps, too)
  asks(events, intern, out, texts) {
    return {
      needProgramming: !this.programming && wantsProgramming(events, intern), needDocNames: !this.docNames && wantsNames(intern, events, texts),
      needPy: out.sageItems.some((it, n) => isPy(it) && !it.err && /^(ok|stale)$/.test(out.sageStates?.[n]?.s)),
    };
  }
  *steps(text, { cold = false, sage, inputs, again = false } = {}) {
    // A newly installed package command can change expansion from the preamble
    // onwards. Invalidate this engine's checkpoints and results pass together.
    if (this.docNames !== docNames) { this.docNames = docNames; cold = true; this.rp = null; }
    if (this.frontmatter !== frontmatter) { this.frontmatter = frontmatter; cold = true; this.rp = null; }
    if (this.algorithms !== algorithms) { this.algorithms = algorithms; cold = true; this.rp = null; }
    if (this.programming !== programming) { this.programming = programming; cold = true; this.rp = null; }
    if (sage !== undefined) this.opts = Object.assign({}, this.opts, { sage });
    if (inputs !== undefined) {
      // (the host's version of what it read changes whenever any of it does; without one, the files' fingerprints)
      const key = !inputs ? "" : inputs.version !== undefined ? "v" + inputs.version : JSON.stringify([...inputs.files].map(([k, v]) => [k, v.length, hash32(v)]));
      if (key !== this.inputsKey) { this.inputsKey = key; cold = true; }
      this.inputs = inputs;
    }
    // A late boxes import adds package definitions. Refresh both expansions once on installation.
    if (this.boxes !== Machine.prototype.boxPackage) {
      this.boxes = Machine.prototype.boxPackage;
      this.prev = this.rp = null;
    }
    const t0 = now();
    setPosEpoch(++this.epoch);
    docNames?.setKinds(this.kinds);
    setInputResolver(this.inputs ? this.inputs.resolve : null, this.inputs?.jobname ?? null);
    const files = new Map([["main.tex", text], ...(this.inputs ? [...this.inputs.files].filter(([k]) => k !== "main.tex") : [])]);
    let res, mode, inc = null;
    const all = () => coldSteps(files, "main.tex", { limits: LIMITS, Tmin: 1500, pause: () => now() > this.until });
    // (the document's own packages are always tried first; a run that fell back to leaving them out is decided afresh at
    //  the next update, from the start (the edit may have removed the package, or made another fail))
    setLocalSty(true);
    if (this.fellBack) cold = true;
    // (calc's expressions, natbib's settings and a code item's text come with chunks: one installed since the last run,
    //  and the document is expanded again)
    const P = Machine.prototype, parts = [P.calcInt, P.natSetting, P.sageArg, hasInternals()].filter(Boolean).length;
    if (this.parts !== (this.parts = parts)) cold = true;
    // (one clock for a whole result: a minute or a day later, a document that prints it is expanded again)
    if (this.clock && clockMoved(this.clock)) cold = true;
    if (!this.clock || cold) this.clock = newClock();
    else this.clock.at = new Date();   // (what was read of it is the same now: a first \today or \time in an edit reads the present)
    setClock(this.clock);
    this.fellBack = null;
    const edit = this.prev && this.text !== null ? diffEdit(this.text, text) : null;
    if (!cold && this.prev && this.prev.outcome === "ok" && edit) {
      inc = yield* incrementalSteps(this.prev, edit); res = inc.res; mode = inc.stats.mode;
    } else if (!cold && this.prev && this.text === text) { res = this.prev; mode = "unchanged"; }
    else { res = yield* all(); mode = "cold"; }
    // (the packages of its own the document has read: a cold run's, plus those an incremental run read again)
    this.styRead = mode === "cold" ? localStyRead() : [...new Set([...(this.styRead || []), ...localStyRead()])];
    // (they took the expansion past a bound (a style's size commands in a loop, a ruler's counters), or swallowed the
    //  rest of the document (\begin{document} never reached, the page the package's own text): the document again
    //  without them, as before they were read; taken only if that run is whole and reaches the document)
    const hasDoc = (r) => r.units.some((u) => u.ev && u.ev.some((e) => typeof e === "object" && e && e.k === "doc"));
    const bound = res.outcome !== "ok" && /^E-BOUND/.test(String(res.outcome));
    if ((bound || !hasDoc(res)) && this.styRead.length) {
      setLocalSty(false);
      const again = yield* all();
      if (again.outcome === "ok" && hasDoc(again)) {
        // (each package of its own the document asks for, said once: those left out, read or not before the failure)
        const names = new Set();
        for (const u of again.units) for (const e of u.ev || []) if (typeof e === "object" && e && e.k === "pkg") for (const n of e.names || []) if (e.where?.[n] === "local") names.add(n);
        this.fellBack = { names: [...names].slice(0, 64), why: bound ? String(res.outcome) : "the document's \\begin{document} was never reached after it" };
        res = again; mode = "cold";
      } else setLocalSty(true);
    }
    // the D4 machine of a result is never needed again; dropping it keeps an editing session from retaining
    // every earlier version through the resumed machine's checkpoint callback
    res.m = null;
    const t1 = now();
    const events = [], inputRefs = new Set();
    // (source positions in events reused from the last run, from units the edit didn't re-expand: those past the edit
    //  move by its length change; markers made in this run are already right; an \begin's line, "bpos", too,
    //  which an environment's error refers to)
    const shift = edit && mode !== "cold" ? { end: edit.end, d: edit.text.length - (edit.end - edit.start) } : null;
    if (shift) this.moved = { shift, undo: inc.undo, epoch: this.epoch };   // (what drop puts back)
    // (mk: a unit's events that aren't characters, kept with it)
    for (const u of res.units) if (u.ev) {
      for (const e of (u.mk ??= u.ev.filter((e) => typeof e !== "number"))) {
        // (and a code item's id, H: demo-machine.mjs item)
        if (e.ep !== undefined && e.ep !== this.epoch) { const f = e.k === "pos" || e.k === "bpos" ? "at" : "h"; if (shift && e[f] >= shift.end) e[f] += shift.d; e.ep = this.epoch; }
        if (e.k === "inref" && inputRefs.size < 256) inputRefs.add(e.name);
      }
      for (const e of u.ev) events.push(e);
    }
    // (only the package exclusion flags reach the renderer, for unsupported options/customizations; it retains no
    //  source text and neither this option nor the renderer's opts participates in an expansion or chunk-cache key)
    // (src: the text and its files, read during the render only, for a heading's afterskip given by a length: lengths.mjs)
    const renderOpts = { ...this.opts, refs: mode === "cold" ? null : this.refs, keep: text.length >= (this.opts.keepFrom ?? KEEP_FROM), last: mode === "cold" ? null : this.last, shift, pause: () => now() > this.until, algorithmExcluded: algorithms?.exclusions(events), src: () => [...files.values()].join("\n") };
    let out = yield* renderSteps(events, res.intern, renderOpts), outcome = res.outcome;
    this.refs = out.refs; this.last = out.last;
    // (the page as the results pass draws it, when there are PythonTeX results to read back; the same text and results:
    //  the last one's, not expanded again)
    const tk = this.inputsKey + "\u0000" + text;
    // (a saved result, ok or stale, of a PythonTeX item: the results pass, or, until its chunk is here, needPy)
    const asks = this.asks(events, res.intern, out, [...files.values()]), needPy = asks.needPy;
    asks.needPy &&= !resultsPass;
    const rp = needPy && resultsPass ? resultsPass(events, out, files, this.rp && this.rp.tk === tk ? this.rp : null) : null;
    this.rp = rp && Object.assign(rp, { tk });
    if (rp) {
      const S = out;
      out = yield* renderSteps(rp.ev, rp.res.intern, Object.assign({}, renderOpts, { sage: { states: rp.states } }));
      out.sageItems = S.sageItems; out.sageStates = S.sageStates;
      if (rp.res.outcome !== "ok") outcome = rp.res.outcome;
      for (const e of rp.ev) if (typeof e !== "number" && e.k === "inref" && inputRefs.size < 256) inputRefs.add(e.name);
    }
    // (an \autoref whose name holds commands: only the name its label's kind has is run, and the kinds are known now: the
    //  document once more when they aren't those it was run with, as LaTeX's second run has them from its .aux)
    const kindsKey = JSON.stringify([...(out.autoKinds ?? [])].sort());
    if (kindsKey !== (this.kindsKey ?? "[]") && !again) { this.kinds = out.autoKinds; this.kindsKey = kindsKey; return yield* this.steps(text, { cold: true, again: true }); }
    // (each of the document's own packages left out, at its \usepackage: check says why; on the page as drawn last, the
    //  results pass's too)
    if (this.fellBack) for (const n of this.fellBack.names) out.problems.push({ kind: "localpkg", name: n, why: this.fellBack.why, at: -1 });
    setInputResolver(null);
    const t2 = now();
    // (an \input in the preamble that wasn't read: a note at the top, as nothing of the preamble is shown)
    if (out.inputMisses?.length) {
      out.chunkPos.unshift(-1);
      out.chunks.unshift('<div class="bounderr inputmiss">Not read: ' + out.inputMisses.map((m) => "\\input{" + escHtml(m.name) + "}: " + escHtml(m.why)).join("; ") + ".</div>");
    }
    if (outcome !== "ok") {
      const why = { "E-BOUND-TIME": "it ran for 2.5 s without getting any further (a macro that never stops expanding?)", "E-BOUND-OUTPUT": "it produced 3 million characters without getting any further (a macro that never stops expanding?)", "E-BOUND-WORK": "it exceeded the work budget (a macro that never stops expanding?)" }[outcome] || "a bound was exceeded";
      out.chunkPos.unshift(-1);
      out.chunks.unshift('<div class="bounderr">Expansion stopped (' + String(outcome).replace(/[^A-Z0-9-]/g, "") + "): " + why + ". The preview shows the output up to that point.</div>");
    }
    this.prev = res; this.text = text;
    return {
      chunks: out.chunks, chunkPos: out.chunkPos, sageItems: out.sageItems, sageStates: out.sageStates || [], imageRefs: out.imageRefs || [], inputRefs: [...inputRefs],
      frames: out.frames || [], problems: out.problems || [], cites: out.cites, beamer: !!out.beamer,
      needBeamer: !!out.needBeamer,
      needExam: !!out.needExam,
      needBoxes: !!out.needBoxes,
      needFigures: !!out.needFigures,
      ...asks,
      needTables: !!out.needTables, needLengths: !!out.needLengths,
      needFrontmatter: !!out.needFrontmatter,
      needAlgorithms: !!out.needAlgorithms,
      page: out.page ?? null,
      needGeometry: !!out.needGeometry,
      needJournals: !!out.needJournals,
      needLists: !!out.needLists, needInternals: !!out.needInternals,
      needMath: !!out.needMath,
      needNatbib: !!out.needNatbib,
      needRefNames: !!out.needRefNames,
      needSageShow: !!out.needSageShow,
      stats: Object.assign({}, out.stats, {
        mode, outcome, expandMs: +(t1 - t0).toFixed(1), renderMs: +(t2 - t1).toFixed(1), units: res.units.length, events: events.length,
        reused: inc ? inc.stats.reusedUnits : 0, reexpanded: inc ? inc.stats.reexpandedUnits : res.units.length, chars: text.length,
      }),
    };
  }
}
