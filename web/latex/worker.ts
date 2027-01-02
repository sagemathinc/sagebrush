// The LaTeX editor's engine (a module Worker, dist/sagebrush-latex-worker.js; plan sbspace r5 §4): the source text
// expanded and rendered off the page's thread, its chunks split into pieces (split.ts), bounded.
// In:  {doc, rev, text, images, inputs?, cold?, reset?, diff?}   (doc and rev: the page's request token, echoed back;
//      inputs: {docPath, known, version}, the files \input reads, inputs.ts: kept until the next)
// Out: {doc, rev, ok, items: [{g, h}], groups, pos, imageRefs, inputRefs, stats, check} or {doc, rev, ok: false, error}
//   items: every piece in order; g: the index of the chunk it came from (a group is replaced as one unit).
//   With `diff` asked for, in their place: base, the revision of the last reply (null: none yet, all of it is here), and
//   diff: [{from, drop, add}], in order, in that reply's numbers (preview-result.ts).
//   pos: per group, the source offset where it begins (-1: none known), for keeping source and preview in sync.
// KaTeX's renderToString and layout tree come from the site's shared sagebrush-math.js, imported once (no copy of KaTeX here).
import "./engine/shim.mjs";
// The algorithms and programming chunks import these from this bundle (algorithm-build.mjs).
export { setImplied, registerPackageCommands, CAT, isCs, catOf, codeOf, mkChar, SPACE_TOK, meaning } from "./engine/demo-machine.mjs";
// (the lists below that every lazy chunk adds itself to are one a line, so that two changes that each add a chunk don't conflict)
import {
  Engine, withChunks, installPythontex, installProgramming, once,
  declaresBeamer,
  declaresExam,
  declaresBoxes,
  declaresFigures,
  declaresFrontmatter,
  declaresGeometry,
  declaresLists,
  declaresInternals,
  declaresMath,
  declaresNatbib,
  declaresProgramming,
  declaresTables,
  declaresLengths,
  declaresRedraw,
  declaresRefNames,
  declaresSage,
} from "./engine/pipeline.mjs";
import {
  setKatex,
  installBeamer,
  installExam,
  installBoxes,
  installFigures,
  installFrontmatter,
  installGeometry,
  installJournals,
  installLists,
  installInternals,
  installRedraw,
  installDocNames,
  installMathfix,
  installNatbib,
  installTables,
  installLengths,
  installRefNames,
  installSageShow,
  installAlgorithms,
} from "./engine/render.mjs";
import { packed, previewResult, type Sent } from "./preview-result";
import { WRAPPER_VERSION } from "./engine/sagetex.mjs";
import { engineInputs, inputsVersion, renderInputs, type Known } from "./inputs";
import { needsNames, unclassified } from "./engine/packages.mjs";


let eng: any = null;
// (what the page has of the document: this worker's last reply)
let sent: Sent | null = null;
// (the page's included files, kept from the last message that had them: inputs.ts)
let inputs: { docPath: string; known: Map<string, Known>; version: number } | null = null;
// (it can't be had, with no network say: this worker can draw nothing)
let noMath = false;
const ready = import(/* @vite-ignore */ new URL("sagebrush-math.js", self.location.href).href).then((m: any) => setKatex(m.renderToString, m.__renderToHTMLTree));
ready.catch(() => { noMath = true; });
// (beamer's code, engine/beamer.mjs: a chunk of its own beside this worker (same origin, the same dist/ as the worker
//  itself), fetched once, when a render first says it needs it; a failed fetch stays failed until a reload)
const loadBeamer = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-beamer.js", self.location.href).href).then(installBeamer));
const loadExam = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-exam.js", self.location.href).href).then(installExam));
const loadBoxes = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-boxes.js", self.location.href).href).then(installBoxes));
// (TikZ's drawing, engine/figures.mjs: a chunk of its own too, fetched with KaTeX's when the text has a tikzpicture, else
//  when a render first meets one (needFigures); a failed fetch stays failed until a reload)
// (journal classes' front matter, engine/frontmatter.mjs: a chunk of its own, fetched with KaTeX's when the class is
//  one of them, else when a render says so (needFrontmatter))
const loadFrontmatter = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-frontmatter.js", self.location.href).href).then(installFrontmatter));
const loadFigures = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-figures.js", self.location.href).href).then(installFigures));
// (the tables' code, engine/tables.mjs: the same, when the text has a table or a render meets one (needTables))
const loadTables = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-tables.js", self.location.href).href).then(installTables));
// (the lengths', engine/lengths.mjs: the same (needLengths))
const loadLengths = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-lengths.js", self.location.href).href).then(installLengths));
const loadAlgorithms = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-algorithms.js", self.location.href).href).then(installAlgorithms));
// (geometry's options, engine/geometry.mjs: a chunk of its own, fetched with KaTeX's when the text loads geometry, else
//  when a render says so (needGeometry))
const loadGeometry = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-geometry.js", self.location.href).href).then(installGeometry));
const loadJournals = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-journals.js", self.location.href).href).then(installJournals));
const loadDocNames = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-docnames.js", self.location.href).href).then(installDocNames));
// (natbib's citations, engine/natbib.mjs: the same, when the text loads natbib or a render says so (needNatbib))
const loadNatbib = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-natbib.js", self.location.href).href).then(installNatbib));
// (enumitem's and enumerate's lists and calc's expressions, engine/lists.mjs: the same)
const loadLists = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-lists.js", self.location.href).href).then(installLists));
// (a long document's edits drawn in part, engine/redraw.mjs: fetched when the text is long)
const loadRedraw = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-redraw.js", self.location.href).href).then(installRedraw));
const loadInternals = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-internals.js", self.location.href).href).then(installInternals));
// (cleveref's and \nameref's texts, engine/refnames.mjs, and how code items are shown, engine/sageshow.mjs: the same)
const loadRefNames = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-refnames.js", self.location.href).href).then(installRefNames));
const loadSageShow = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-sageshow.js", self.location.href).href).then(installSageShow));
// (PythonTeX's results pass, engine/pythontex.mjs: a chunk of its own too, fetched only when a document has a PythonTeX
//  result to read back (the update's needPy); then the same text rendered again, not expanded again)
// (a .bib's reading, bib.ts: a chunk of its own too, fetched when a document has a .bib read (and no .bbl): inputs.ts
//  makes the .bbl from it; a failed fetch leaves the placeholder, as with no .bib)
const loadBib = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-bib.js", self.location.href).href).then((m: any) => m.bblFor));
// (the math fix-ups, engine/mathfix.mjs: a chunk of its own too, fetched with KaTeX's when the text uses what they are
//  for (declaresMath), else when a render first has a formula KaTeX failed on or a command it doesn't know (needMath))
const loadMath = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-math.js", self.location.href).href).then(installMathfix));
// (the names of TeX Live's packages and LaTeX's commands, tex-names.ts: a chunk of its own, fetched when a render has a
//  package the preview doesn't list or a command it doesn't know, and classify.mjs that uses them (names.ts); a failed
//  fetch says the package as unsupported and the command as before)
let names: any = null;
const loadNames = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-names.js", self.location.href).href).then((m: any) => (names = m)));
// (TeX programming, engine/programming.mjs: the same, when the text has \newcount, \loop, \MakeUppercase, ifthen or etoolbox,
//  or a result says so (needProgramming))
const loadProgramming = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-programming.js", self.location.href).href).then(installProgramming));
const loadPythontex = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-pythontex.js", self.location.href).href).then(installPythontex));

self.onmessage = async (e: MessageEvent) => {
  const m = e.data || {};
  const echo = { doc: m.doc, rev: m.rev };
  try {
    // (a document that declares beamer, exam or boxes: its chunk fetched with KaTeX's, before the first render, so that render is the
    //  only one; a failed fetch is withChunks' below, the notice)
    const t0 = String(m.text ?? "");
    await Promise.all([
      ready,
      declaresBeamer(t0) && loadBeamer().catch(() => {}),
      declaresExam(t0) && loadExam().catch(() => {}),
      declaresBoxes(t0) && loadBoxes().catch(() => {}),
      declaresFigures(t0) && loadFigures().catch(() => {}),
      declaresFrontmatter(t0) && loadFrontmatter().catch(() => {}),
      declaresGeometry(t0) && loadGeometry().catch(() => {}),
      declaresLists(t0) && loadLists().catch(() => {}),
      declaresInternals(t0) && loadInternals().catch(() => {}),
      declaresMath(t0) && loadMath().catch(() => {}),
      declaresNatbib(t0) && loadNatbib().catch(() => {}),
      declaresProgramming(t0) && loadProgramming().catch(() => {}),
      declaresTables(t0) && loadTables().catch(() => {}),
      declaresLengths(t0) && loadLengths().catch(() => {}),
      declaresRedraw(t0) && loadRedraw().catch(() => {}),
      declaresRefNames(t0) && loadRefNames().catch(() => {}),
      declaresSage(t0) && loadSageShow().catch(() => {}),
    ]);
    // (the page that asked counts how long the document takes from here, not from a slow download: editor.ts)
    if (m.began) (self as any).postMessage({ ...echo, began: true });
    // (saved results only of this wrapper: sagetex.mjs's WRAPPER_VERSION is part of every item's key too)
    const sage = m.sage && m.sage.wrapper === WRAPPER_VERSION && Array.isArray(m.sage.saved) ? { saved: m.sage.saved.slice(0, 1000) } : undefined;
    // (run: the page can run the code (its Run button), so a code item not run yet says how: sagetex.mjs RUN_HINT)
    if (!eng || m.reset) eng = new Engine({ images: m.images || {}, sage, run: !!m.run });
    else eng.opts = Object.assign({}, eng.opts, { images: m.images || {}, sage, run: !!m.run });
    if (m.inputs && typeof m.inputs.docPath === "string" && Array.isArray(m.inputs.known)) inputs = { docPath: m.inputs.docPath, known: new Map(m.inputs.known.slice(0, 1024)), version: Number(m.inputs.version) || 0 };
    const hasBib = !!inputs && [...inputs.known].some(([p, k]) => /\.bib$/i.test(p) && "text" in k);
    const makeBbl = hasBib ? await loadBib().catch(() => undefined) : undefined;
    const text = String(m.text ?? "");
    // (the inputs with a .bib's .bbl made for the keys the render cites, inputs.ts renderInputs: a \cite inside a macro gets
    //  its entry, as LaTeX's second run; their version with the .bbl's hash, inputsVersion)
    const optsOf = (x: ReturnType<typeof engineInputs> | null) => x ? { inputs: { files: x.files, resolve: x.resolve, jobname: x.jobname, version: inputsVersion(x, inputs!.version) } } : {};
    let opts = {} as ReturnType<typeof optsOf>;
    // (the first render of a long document: its first pages go to the page as soon as they are drawn, the rest after; what the
    //  page was given then is what the whole reply's changes start from)
    const draw = (o: any): any => {
      if (!m.first || sent) return eng!.update(text, o);
      for (const run = eng!.start(text, o);;) {
        const s: any = run.step(50);
        if (s.done) return s.result;
        if (!s.chunks?.length || sent) continue;
        const first = previewResult({ chunks: s.chunks, stats: { outcome: "ok" } }, text, null, m.rev) as any;
        sent = first.sent;
        (self as any).postMessage({ ...echo, ok: true, first: 1, base: null, diff: first.diff }, packed(first.diff));
      }
    };
    const settle = (cold: boolean): any => {
      if (!inputs) return draw({ cold });
      return renderInputs((cited) => engineInputs(inputs!.docPath, inputs!.known, false, text, makeBbl, cited), (x) => { const o = optsOf(x); const res = draw({ cold, ...o }); opts = o; return res; }).r;
    };
    let r = settle(!!m.cold);
    // (TeX programming the text didn't declare: the same, as it can choose what is read)
    if (r.needProgramming && await loadProgramming().then(() => true, () => false)) r = settle(false);
    // (a table the text didn't declare, in an \input or made by a macro: its chunk first, and the inputs settled again with
    //  its cells read, as a \cite in one adds its entry to the .bbl and an overlay command asks for beamer)
    if (r.needTables && await loadTables().then(() => true, () => false)) r = settle(false);
    const cited = hasBib ? JSON.stringify(r.cites) : "";
    // (beamer's, PythonTeX's, exam's, boxes', the figures' and the math fix-ups' chunks, as the result needs them, in pipeline.mjs's order; the same text
    //  rendered again after each, expanded again only when the boxes chunk adds its definitions)
    const chunks = (x: any) => withChunks(x, {
      beamer: loadBeamer,
      frontmatter: loadFrontmatter,
      programming: loadProgramming,
      pythontex: loadPythontex,
      algorithms: loadAlgorithms,
      exam: loadExam,
      boxes: loadBoxes,
      tables: loadTables,
      lengths: loadLengths,
      figures: loadFigures,
      geometry: loadGeometry,
      journals: loadJournals,
      lists: loadLists,
      internals: loadInternals,
      docnames: loadDocNames,
      math: loadMath,
      natbib: loadNatbib,
      sageshow: loadSageShow,
      refnames: loadRefNames,
    }, () => eng.update(text, opts));
    r = await chunks(r);
    // (a \cite or \nocite{*} a chunk's render brought, in a table or a text a PythonTeX result makes, or natbib's style: the .bbl made again with it, then the
    //  chunks its new entry needs (a journal's name, a formula's fix-ups); this render has no notice of a chunk that failed: said again here)
    if (hasBib && JSON.stringify(r.cites) !== cited) r = await chunks(settle(false));
    // (the problems made exact with the names; the first time they are needed, the reply doesn't wait for their chunk: it
    //  goes now with the problems as far as known (unclassified), and a check-only reply for the same request follows
    //  once the chunk came, which the editor takes if the source is still the same)
    let later: any[] | null = null;
    if (needsNames(r.problems || [])) {
      if (names) r.problems = names.classify(r.problems, names);
      else { later = r.problems; r.problems = unclassified(r.problems); }
    } else r.problems = unclassified(r.problems || []);   // (a harmless package's note, for the names only: never said)
    const { sent: now, ...reply } = previewResult(r, text, m.diff ? sent : undefined, m.rev) as any;
    if (m.diff) sent = now ?? null;
    (self as any).postMessage(Object.assign(echo, reply), m.diff ? packed(reply.diff) : []);
    // (the check-only reply: the classified problems, then previewResult's own (a too-large piece, the cut) after them)
    if (later) {
      const raw = later, own = reply.check.problems.slice(r.problems.length);
      loadNames().then((m: any) => (self as any).postMessage({ doc: echo.doc, rev: echo.rev, ok: true, checkOnly: true, check: { ...reply.check, problems: m.classify(raw, m).concat(own) } })).catch(() => {});
    }
  } catch (err: any) {
    eng = null;
    (self as any).postMessage(Object.assign(echo, { ok: false, error: String((err && err.message) || err).slice(0, 300), missing: noMath }));
  }
};
