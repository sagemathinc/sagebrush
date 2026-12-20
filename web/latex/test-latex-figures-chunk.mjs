// ci: checks.3 order=159 runner=bun
// The LaTeX worker and its lazy chunks as BUILT (Codex on #18025: the source modules share one copy of every module,
// the bundles don't, so a test of the sources can't see what crosses a chunk's boundary). The worker
// (worker.ts), beamer's, exam's, boxes', PythonTeX's and the figures' chunks are bundled here as web/build.ts bundles them, and each
// case runs a fresh copy of the bundled worker in a folder of its own, its message handler called as the page calls
// it; a chunk can be replaced by one whose import fails, as a 404 does:
// - TikZ's problems are named through the chunk's boundary: a node's text width, an empty picture, an axis, a node's
//   text KaTeX can't typeset (render.mjs's error, thrown from the main bundle into the chunk's drawing);
// - a picture a PythonTeX result makes is drawn by the first response (the figures' chunk after PythonTeX's pass);
// - a chunk that failed keeps its notice and problem when another chunk's load renders again: beamer's under the
//   figures', the figures' under PythonTeX's.
// Pictures here are made by a macro (\B{tikzpicture}), so the text doesn't declare them and nothing is fetched early.
//   bun web/latex/test-latex-figures-chunk.mjs
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { declaresBoxes, declaresExam, Engine } from "./engine/pipeline.mjs";
import { itemKey, WRAPPER_VERSION } from "./engine/sagetex.mjs";

const results = [];
const check = (name, ok, detail) => { results.push([name, !!ok]); if (!ok) console.log("FAIL", name, JSON.stringify(detail)?.slice(0, 800)); };
const here = fileURLToPath(new URL(".", import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "latex-figures-chunk-"));
try {
  // ---- the bundles, as web/build.ts makes them (the test build's defines)
  const define = { __SB_LATEX__: "true", __SB_LATEX_TEST__: "true", __SB_LATEX_HOSTS__: JSON.stringify(["127.0.0.1", "localhost"]) };
  const built = join(tmp, "built");
  for (const [entry, name] of [["worker.ts", "sagebrush-latex-worker.js"], ["engine/beamer.mjs", "sagebrush-latex-beamer.js"], ["engine/pythontex.mjs", "sagebrush-latex-pythontex.js"], ["engine/exam.mjs", "sagebrush-latex-exam.js"], ["engine/boxes.mjs", "sagebrush-latex-boxes.js"], ["engine/figures.mjs", "sagebrush-latex-figures.js"]]) {
    const r = await Bun.build({ entrypoints: [join(here, entry)], outdir: built, naming: name, target: "browser", format: "esm", minify: true, define });
    if (!r.success) throw new Error("bundling " + entry + ": " + r.logs.join("; "));
  }
  const examFile = join(built, "sagebrush-latex-exam.js");
  writeFileSync(examFile, "self.examLoaded = true;\n" + readFileSync(examFile, "utf8"));
  const boxesFile = join(built, "sagebrush-latex-boxes.js");
  writeFileSync(boxesFile, "self.boxesLoaded = true;\n" + readFileSync(boxesFile, "utf8"));
  // (the site's shared KaTeX, sagebrush-math.js, as the worker imports it: renderToString and the layout tree)
  const katexPath = join(here, "..", "..", "node_modules", "katex", "dist", "katex.mjs");
  writeFileSync(join(built, "sagebrush-math.js"), `import k from ${JSON.stringify(pathToFileURL(katexPath).href)};\nexport const renderToString = k.renderToString;\nexport const __renderToHTMLTree = k.__renderToHTMLTree;\n`);
  const FAILS = 'throw new Error("HTTP 404");\n';

  // one request to a fresh bundled worker: {fail: [chunk file names whose import fails]} -> the worker's reply
  let n = 0;
  async function ask(msg, { fail = [] } = {}) {
    const dir = join(tmp, "case" + ++n); mkdirSync(dir);
    for (const f of ["sagebrush-latex-worker.js", "sagebrush-latex-beamer.js", "sagebrush-latex-pythontex.js", "sagebrush-latex-figures.js", "sagebrush-latex-exam.js", "sagebrush-latex-boxes.js", "sagebrush-math.js"]) {
      if (fail.includes(f)) writeFileSync(join(dir, f), FAILS); else copyFileSync(join(built, f), join(dir, f));
    }
    const out = [];
    const worker = pathToFileURL(join(dir, "sagebrush-latex-worker.js")).href;
    Object.defineProperty(globalThis, "self", { value: { location: { href: worker }, postMessage: (m) => out.push(m) }, configurable: true, writable: true });
    await import(worker);
    await self.onmessage({ data: { doc: 1, rev: 1, ...msg } });
    return out[0];
  }
  const html = (rep) => (rep?.items || []).map((it) => it.h).join("");
  const probs = (rep) => rep?.check?.problems || [];
  const doc = (b, pre = "") => "\\documentclass{article}\n\\usepackage{tikz}\n" + pre + "\\begin{document}\n" + b + "\n\\end{document}\n";
  const B = "\\def\\B{\\begin}\\def\\E{\\end}\n";
  const pic = (body) => "\\B{tikzpicture}" + body + "\\E{tikzpicture}";

  // ---- exam: only the class declaration preloads it. A late class declaration loads it on demand.
  // A questions environment in another class never fetches it.
  {
    const exam = "\\documentclass[11pt,addpoints]{exam}\n\\begin{document}\\numpoints\\begin{questions}\\question[2] A\\end{questions}\\end{document}";
    const late = "%".repeat(1024) + "\n" + exam;
    check("exam-first-KiB", declaresExam("% hi\n\\RequirePackage{x}\n" + exam) && !declaresExam(late) && !declaresExam("% " + exam) && !declaresExam("\\verb|" + exam + "|"));
    const plain = await ask({ text: doc("\\question % \\begin{questions}\nA") });
    check("exam-not-fetched", plain?.ok && !self.examLoaded && probs(plain).some((p) => p.name === "question"), probs(plain));
    const early = await ask({ text: exam });
    check("exam-declared", early?.ok && self.examLoaded && early.stats.mode === "cold" && html(early).includes("(2 points)") && !probs(early).length, early);
    const hidden = await ask({ text: doc("\\B{questions}\\question A\\E{questions}", B) });
    check("exam-article", hidden?.ok && !self.examLoaded && probs(hidden).some((p) => p.name === "question"), hidden);
    const demand = await ask({ text: late });
    check("exam-on-demand", demand?.ok && self.examLoaded && demand.stats.mode === "unchanged" && html(demand).includes('class="exam-question"'), demand);
    const failed = await ask({ text: late }, { fail: ["sagebrush-latex-exam.js"] });
    check("exam-notice", failed?.ok && /Exam questions could not be loaded \(HTTP 404\).*reload/.test(html(failed)) && probs(failed).filter((p) => p.kind === "exam").length === 1, failed);
  }

  // ---- boxes: a package declaration preloads the chunk. Expansion can also request it without TikZ.
  {
    const pkg = "\\usepackage{framed}";
    check("boxes-declarations", declaresBoxes("\\documentclass{article}\\usepackage[skins]{xcolor, tcolorbox}")
      && !declaresBoxes("% " + pkg) && !declaresBoxes("\\verb|" + pkg + "|") && !declaresBoxes("\\usepackage{mdframed}")
      && !declaresBoxes(" ".repeat(1024) + pkg));
    const plain = await ask({ text: "\\documentclass{article}\n% " + pkg + "\n\\begin{document}Plain\\end{document}" });
    check("boxes-not-fetched", plain?.ok && !self.boxesLoaded, plain);
    for (const env of ["tcolorbox", "framed"]) {
      const early = await ask({ text: doc("\\begin{" + env + "}Early\\end{" + env + "}", "\\usepackage{" + env + "}\n") });
      check("boxes-declared-" + env, early?.ok && self.boxesLoaded && early.stats.mode === "cold" && html(early).includes('class="' + env + '"') && !probs(early).length, early);
    }
    // A package loaded by expansion misses the declaration hint. Its definitions need a fresh pass.
    const late = B + "\\def\\loadboxes{\\usepackage{framed,tcolorbox}}\\loadboxes\n";
    const text = doc("\\B{framed}\\tcbox{Inside}\\E{framed}", late);
    const rep = await ask({ text }, { fail: ["sagebrush-latex-figures.js"] });
    check("bundled-boxes", rep?.ok && self.boxesLoaded && rep.stats.mode === "cold" && !probs(rep).length && /class="framed".*width:fit-content.*Inside/.test(html(rep)), rep);
    const env = await ask({ text: doc("\\B{leftbar}Bar\\E{leftbar}", late) });
    check("boxes-env-on-demand", env?.ok && self.boxesLoaded && html(env).includes('class="leftbar"'), env);
    const cmd = await ask({ text: doc("\\tcbox{Tag}", late) });
    check("boxes-command-on-demand", cmd?.ok && self.boxesLoaded && /width:fit-content.*Tag/.test(html(cmd)), cmd);
    const missing = await ask({ text: doc("\\tcbox{Tag}\\B{framed}X\\E{framed}", B) });
    check("boxes-without-package", missing?.ok && !self.boxesLoaded && !html(missing).includes("fit-content") && !html(missing).includes('class="framed"'), missing);
    const failed = await ask({ text: doc("\\B{framed}Inside\\E{framed}" + pic("\\draw (0,0) -- (1,1);"), B + pkg + "\n") }, { fail: ["sagebrush-latex-boxes.js"] });
    check("bundled-boxes-failed", failed?.ok && probs(failed).filter((p) => p.kind === "boxes").length === 1
      && /LaTeX boxes could not be loaded \(HTTP 404\).*reload/.test(html(failed)) && html(failed).includes("Inside") && html(failed).includes('class="tikz"'), failed);
  }

  // ---- TikZ's problems through the chunk's boundary
  {
    const cases = [
      ["text width", pic("\\draw (0,0) -- (1,1) node[right, text width=2cm] {x};"), /text width/],
      ["empty", pic(""), /an empty picture/],
      ["axis", pic("\\begin{axis}\\end{axis}"), /the axis environment/],
      ["katex", pic("\\node at (0,0) {$\\nosuchcommandxyz$};"), /KaTeX can(?:'|&#39;)t typeset/],
    ];
    for (const [name, body, why] of cases) {
      const rep = await ask({ text: doc("A " + body + " B", B) });
      const h = html(rep), ps = probs(rep).filter((p) => p.kind === "not-rendered" && /^tikzpicture/.test(p.name));
      check("bundled-named-" + name, rep?.ok && ps.length === 1 && why.test(ps[0].name) && /class="placeholder">\[tikzpicture: /.test(h) && !/rendering failed|renderErrors/.test(h) && !rep.stats?.renderErrors, { problems: probs(rep), renderErrors: rep?.stats?.renderErrors, h: h.slice(0, 300) });
    }
    const ok = await ask({ text: doc(pic("\\draw (0,0) -- (1,1);"), B) });
    check("bundled-drawn", ok?.ok && /class="tikz"/.test(html(ok)) && !probs(ok).some((p) => /tikz|figures/.test(p.kind + p.name)), probs(ok));
  }

  // ---- a picture a PythonTeX result makes: drawn by the first response
  const pyDoc = doc("A \\py{draw()} B", "\\usepackage{pythontex}\n");
  const saved = (src, vals) => new Engine().update(src).sageItems.map((it, k) => ({ key: itemKey(it), s: "ok", latex: vals[k] }));
  {
    const rep = await ask({ text: pyDoc, sage: { wrapper: WRAPPER_VERSION, saved: saved(pyDoc, ["\\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture}"]) } });
    const h = html(rep);
    check("bundled-pythontex-picture-first-response", rep?.ok && /class="tikz"/.test(h) && !h.includes('class="placeholder">[tikzpicture]') && !probs(rep).some((p) => p.kind === "figures"), { problems: probs(rep), h: h.slice(0, 300) });
  }

  // ---- a failed chunk's notice stays when another chunk's load renders again
  {
    const beamerDoc = "\\documentclass{beamer}\n\\usepackage{tikz}\n" + B + "\\begin{document}\n\\begin{frame}\n" + pic("\\draw (0,0) -- (1,1);") + "\n\\end{frame}\n\\end{document}\n";
    const rep = await ask({ text: beamerDoc }, { fail: ["sagebrush-latex-beamer.js"] });
    const h = html(rep);
    check("bundled-beamer-failed-kept-under-figures", rep?.ok && /Beamer(?:'|&#39;)s slides could not be loaded \(HTTP 404\)/.test(h) && probs(rep).some((p) => p.kind === "beamer") && /class="tikz"/.test(h), { problems: probs(rep), h: h.slice(0, 300) });
    const pyPic = doc("A \\py{x} " + pic("\\draw (0,0) -- (1,1);") + " B", "\\usepackage{pythontex}\n" + B);
    const rep2 = await ask({ text: pyPic, sage: { wrapper: WRAPPER_VERSION, saved: saved(pyPic, ["RESULT-TEXT"]) } }, { fail: ["sagebrush-latex-figures.js"] });
    const h2 = html(rep2);
    check("bundled-figures-failed-kept-under-pythontex", rep2?.ok && /TikZ(?:'|&#39;)s pictures could not be loaded \(HTTP 404\)/.test(h2) && probs(rep2).filter((p) => p.kind === "figures").length === 1 && h2.includes("RESULT-TEXT") && h2.includes('class="placeholder">[tikzpicture]'), { problems: probs(rep2), h: h2.slice(0, 300) });
    const rep3 = await ask({ text: beamerDoc.replace("\\begin{frame}\n", "\\begin{frame}\nA \\py{x} B\n").replace("\\usepackage{tikz}", "\\usepackage{tikz}\n\\usepackage{pythontex}"), sage: { wrapper: WRAPPER_VERSION, saved: saved(beamerDoc.replace("\\begin{frame}\n", "\\begin{frame}\nA \\py{x} B\n").replace("\\usepackage{tikz}", "\\usepackage{tikz}\n\\usepackage{pythontex}"), ["RESULT-TEXT"]) } }, { fail: ["sagebrush-latex-beamer.js"] });
    const h3 = html(rep3);
    check("bundled-beamer-failed-kept-under-pythontex-and-figures", rep3?.ok && probs(rep3).filter((p) => p.kind === "beamer").length === 1 && h3.includes("RESULT-TEXT") && /class="tikz"/.test(h3), { problems: probs(rep3), h: h3.slice(0, 300) });
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

const failed = results.filter(([, ok]) => !ok).map(([n]) => n);
if (failed.length) { console.log("FAIL: " + failed.length + " of " + results.length + ": " + failed.join(", ")); process.exit(1); }
console.log("ok: the LaTeX worker and its chunks as built, " + results.length + " checks");
