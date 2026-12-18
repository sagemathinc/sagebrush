// The LaTeX editor's engine (a module Worker, dist/sagebrush-latex-worker.js; plan sbspace r5 §4): the source text
// expanded and rendered off the page's thread, its chunks split into pieces (split.ts), bounded.
// In:  {doc, rev, text, images, inputs?, cold?, reset?}   (doc and rev: the page's request token, echoed back;
//      inputs: {docPath, known, version}, the files \input reads, inputs.ts: kept until the next)
// Out: {doc, rev, ok, items: [{g, h}], groups, pos, imageRefs, inputRefs, stats, check} or {doc, rev, ok: false, error}
//   items: every piece in order; g: the index of the chunk it came from (a group is replaced as one unit).
//   pos: per group, the source offset where it begins (-1: none known), for keeping source and preview in sync.
// KaTeX's renderToString and layout tree come from the site's shared sagebrush-math.js, imported once (no copy of KaTeX here).
import "./engine/shim.mjs";
import { Engine, withChunks, installPythontex, once, declaresBeamer, declaresFigures, declaresFrontmatter, declaresTables } from "./engine/pipeline.mjs";
import { setKatex, installBeamer, installFigures, installFrontmatter, installTables } from "./engine/render.mjs";
import { previewResult } from "./preview-result";
import { WRAPPER_VERSION } from "./engine/sagetex.mjs";
import { engineInputs, inputsVersion, renderInputs, type Known } from "./inputs";


let eng: any = null;
// (the page's included files, kept from the last message that had them: inputs.ts)
let inputs: { docPath: string; known: Map<string, Known>; version: number } | null = null;
const ready = import(/* @vite-ignore */ new URL("sagebrush-math.js", self.location.href).href).then((m: any) => setKatex(m.renderToString, m.__renderToHTMLTree));
// (beamer's code, engine/beamer.mjs: a chunk of its own beside this worker (same origin, the same dist/ as the worker
//  itself), fetched once, when a render first says it needs it; a failed fetch stays failed until a reload)
const loadBeamer = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-beamer.js", self.location.href).href).then(installBeamer));
// (TikZ's drawing, engine/figures.mjs: a chunk of its own too, fetched with KaTeX's when the text has a tikzpicture, else
//  when a render first meets one (needFigures); a failed fetch stays failed until a reload)
// (journal classes' front matter, engine/frontmatter.mjs: a chunk of its own, fetched with KaTeX's when the class is
//  one of them, else when a render says so (needFrontmatter))
const loadFrontmatter = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-frontmatter.js", self.location.href).href).then(installFrontmatter));
// (the table packages' code, engine/tables.mjs: a chunk of its own, fetched with KaTeX's when the text loads multirow,
//  makecell or longtable, else when a render meets one of their commands (needTables))
const loadTables = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-tables.js", self.location.href).href).then(installTables));
const loadFigures = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-figures.js", self.location.href).href).then(installFigures));
// (PythonTeX's results pass, engine/pythontex.mjs: a chunk of its own too, fetched only when a document has a PythonTeX
//  result to read back (the update's needPy); then the same text rendered again, not expanded again)
// (a .bib's reading, bib.ts: a chunk of its own too, fetched when a document has a .bib read (and no .bbl): inputs.ts
//  makes the .bbl from it; a failed fetch leaves the placeholder, as with no .bib)
const loadBib = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-bib.js", self.location.href).href).then((m: any) => m.bblFor));
const loadPythontex = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-pythontex.js", self.location.href).href).then(installPythontex));

self.onmessage = async (e: MessageEvent) => {
  const m = e.data || {};
  const echo = { doc: m.doc, rev: m.rev };
  try {
    // (a document that declares beamer: its chunk fetched with KaTeX's, before the first render, so that render is the
    //  only one; a failed fetch is withBeamer's below, the notice)
    const t0 = String(m.text ?? "");
    await Promise.all([ready, declaresBeamer(t0) && loadBeamer().catch(() => {}), declaresFigures(t0) && loadFigures().catch(() => {}), declaresFrontmatter(t0) && loadFrontmatter().catch(() => {}), declaresTables(t0) && loadTables().catch(() => {})]);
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
    let opts = {} as ReturnType<typeof optsOf>, r: any;
    if (inputs) {
      const got = renderInputs((cited) => engineInputs(inputs!.docPath, inputs!.known, false, text, makeBbl, cited), (x) => { const o = optsOf(x); const res = eng!.update(text, { cold: !!m.cold, ...o }); opts = o; return res; });
      r = got.r;
    } else r = eng.update(text, { cold: !!m.cold });
    // (rendered again with beamer's code: the same text, so not expanded again)
    // (beamer's, PythonTeX's and the figures' chunks, as the result needs them, in pipeline.mjs's order; the same text
    //  rendered again after each, not expanded again)
    r = await withChunks(r, { beamer: loadBeamer, frontmatter: loadFrontmatter, tables: loadTables, pythontex: loadPythontex, figures: loadFigures }, () => eng.update(text, opts));
    (self as any).postMessage(Object.assign(echo, previewResult(r, text)));
  } catch (err: any) {
    eng = null;
    (self as any).postMessage(Object.assign(echo, { ok: false, error: String((err && err.message) || err).slice(0, 300) }));
  }
};
