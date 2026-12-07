// The LaTeX editor's engine (a module Worker, dist/sagebrush-latex-worker.js; plan sbspace r5 §4): the source text
// expanded and rendered off the page's thread, its chunks split into pieces (split.ts), bounded.
// In:  {doc, rev, text, images, inputs?, cold?, reset?}   (doc and rev: the page's request token, echoed back;
//      inputs: {docPath, known, version}, the files \input reads, inputs.ts: kept until the next)
// Out: {doc, rev, ok, items: [{g, h}], groups, pos, imageRefs, inputRefs, stats, check} or {doc, rev, ok: false, error}
//   items: every piece in order; g: the index of the chunk it came from (a group is replaced as one unit).
//   pos: per group, the source offset where it begins (-1: none known), for keeping source and preview in sync.
// KaTeX's renderToString and layout tree come from the site's shared sagebrush-math.js, imported once (no copy of KaTeX here).
import "./engine/shim.mjs";
import { Engine, withBeamer, withPythontex, installPythontex, once, declaresBeamer } from "./engine/pipeline.mjs";
import { setKatex, installBeamer } from "./engine/render.mjs";
import { boundRender, tooLargeProblem } from "./split";
import { WRAPPER_VERSION, itemKey } from "./engine/sagetex.mjs";
import { engineInputs, inputsVersion, renderInputs, type Known } from "./inputs";
import { needsNames, unclassified } from "./engine/packages.mjs";


let eng: any = null;
// (the page's included files, kept from the last message that had them: inputs.ts)
let inputs: { docPath: string; known: Map<string, Known>; version: number } | null = null;
const ready = import(/* @vite-ignore */ new URL("sagebrush-math.js", self.location.href).href).then((m: any) => setKatex(m.renderToString, m.__renderToHTMLTree));
// (beamer's code, engine/beamer.mjs: a chunk of its own beside this worker (same origin, the same dist/ as the worker
//  itself), fetched once, when a render first says it needs it; a failed fetch stays failed until a reload)
const loadBeamer = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-beamer.js", self.location.href).href).then(installBeamer));
// (PythonTeX's results pass, engine/pythontex.mjs: a chunk of its own too, fetched only when a document has a PythonTeX
//  result to read back (the update's needPy); then the same text rendered again, not expanded again)
// (a .bib's reading, bib.ts: a chunk of its own too, fetched when a document has a .bib read (and no .bbl): inputs.ts
//  makes the .bbl from it; a failed fetch leaves the placeholder, as with no .bib)
const loadBib = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-bib.js", self.location.href).href).then((m: any) => m.bblFor));
// (the names of TeX Live's packages and LaTeX's commands, tex-names.ts: a chunk of its own, fetched when a render has a
//  package the preview doesn't list or a command it doesn't know, and classify.mjs that uses them (names.ts); a failed
//  fetch says the package as unsupported and the command as before)
let names: any = null;
const loadNames = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-names.js", self.location.href).href).then((m: any) => (names = m)));
const loadPythontex = once(() => import(/* @vite-ignore */ new URL("sagebrush-latex-pythontex.js", self.location.href).href).then(installPythontex));

self.onmessage = async (e: MessageEvent) => {
  const m = e.data || {};
  const echo = { doc: m.doc, rev: m.rev };
  try {
    // (a document that declares beamer: its chunk fetched with KaTeX's, before the first render, so that render is the
    //  only one; a failed fetch is withBeamer's below, the notice)
    await Promise.all([ready, declaresBeamer(String(m.text ?? "")) && loadBeamer().catch(() => {})]);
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
    r = await withBeamer(r, loadBeamer, () => eng.update(text, opts));
    if (r.needPy) r = await withPythontex(r, loadPythontex, () => eng.update(text, opts));
    // (each piece with its UTF-8 size, b: the page's patch budget charges the same measure as split.ts; a chunk shown
    //  as a placeholder: latex_check's warning at its place, check.ts; past RENDER_BOUNDS, the document up to there and
    //  a note where it stops, said to latex_check too)
    // (the problems made exact with the names; the first time they are needed, the reply doesn't wait for their chunk: it
    //  goes now with the problems as far as known (unclassified), and a check-only reply for the same request follows
    //  once the chunk came, which the editor takes if the source is still the same)
    let later: any[] | null = null;
    if (needsNames(r.problems || [])) {
      if (names) r.problems = names.classify(r.problems, names);
      else { later = r.problems; r.problems = unclassified(r.problems); }
    } else r.problems = unclassified(r.problems || []);   // (a harmless package's note, for the names only: never said)
    const tooLarge: { kind: string; name: string; at: number }[] = [];
    const { items, groups, pos, cut } = boundRender(r.chunks, r.chunkPos, text, (g, why, size) => tooLarge.push(tooLargeProblem(why, size, r.chunkPos?.[g])));
    if (cut) tooLarge.push({ kind: "toolong", name: "the rest of the document", at: cut.at });
    // (what latex_check reports, check.ts: small, the problems bounded by the renderer)
    const check = { outcome: String(r.stats.outcome), beamer: !!r.beamer, problems: (r.problems || []).concat(tooLarge), frames: r.frames || [], sage: (r.sageItems || []).map((it: any, k: number) => ({ mode: String(it.mode), err: it.err ?? null, at: typeof it.at === "number" ? it.at : -1, ...(r.sageStates?.[k] ? { s: r.sageStates[k].s, msg: r.sageStates[k].msg } : {}),
        // (and what the editor's Run needs, run-core.mjs: the item's key, its code, a refused one's name; the code
        //  is the document's own, so all of it is at most the text sent)
        key: itemKey(it), ...(typeof it.code === "string" && !it.err ? { code: it.code } : {}), ...(it.name ? { name: String(it.name) } : {}) })) };
    (self as any).postMessage(Object.assign(echo, { ok: true, items, groups, pos, imageRefs: r.imageRefs || [], inputRefs: r.inputRefs || [], stats: r.stats, tooLarge: !!cut, check }));
    if (later) { const raw = later; loadNames().then((m: any) => (self as any).postMessage({ doc: echo.doc, rev: echo.rev, ok: true, checkOnly: true, check: { ...check, problems: m.classify(raw, m).concat(tooLarge) } })).catch(() => {}); }
  } catch (err: any) {
    eng = null;
    (self as any).postMessage(Object.assign(echo, { ok: false, error: String((err && err.message) || err).slice(0, 300) }));
  }
};
