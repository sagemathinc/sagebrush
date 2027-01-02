// ci: checks.3 order=159 runner=bun
// The LaTeX worker and its lazy chunks as BUILT (Codex on #18025: the source modules share one copy of every module,
// the bundles don't, so a test of the sources can't see what crosses a chunk's boundary). The worker
// (worker.ts), beamer's, exam's, boxes', PythonTeX's, algorithms', tables' and figures' chunks are bundled here as web/build.ts bundles them, and each
// case runs a fresh copy of the bundled worker in a folder of its own, its message handler called as the page calls
// it; a chunk can be replaced by one whose import fails, as a 404 does:
// - TikZ's problems are named through the chunk's boundary: a node's text width, an empty picture, an axis, a node's
//   text KaTeX can't typeset (KaTeX's own error, from the main bundle, met in the chunk's drawing; it asks for the
//   math fix-ups' chunk, bundled here too, and one that still fails with them is said once, not asked for again: #18158);
// - a picture a PythonTeX result makes is drawn by the first response (the figures' chunk after PythonTeX's pass);
// - enumitem's labels and calc's expressions from the lists' chunk, declared or not in the text's first 4,096
//   characters (the preload), and without it LaTeX's own labels and a notice;
// - a chunk that failed keeps its notice and problem when another chunk's load renders again: beamer's under the
//   figures', the figures' under PythonTeX's.
// Pictures here are made by a macro (\B{tikzpicture}), so the text doesn't declare them and nothing is fetched early.
//   bun web/latex/test-latex-figures-chunk.mjs
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { algorithmPlugins } from "./algorithm-build.mjs";
import { declaresBoxes, declaresExam, Engine } from "./engine/pipeline.mjs";
import { itemKey, WRAPPER_VERSION } from "./engine/sagetex.mjs";
import { installSageShow } from "./engine/render.mjs";
installSageShow(await import("./engine/sageshow.mjs"));

const results = [];
const check = (name, ok, detail) => { results.push([name, !!ok]); if (!ok) console.log("FAIL", name, JSON.stringify(detail)?.slice(0, 800)); };
const here = fileURLToPath(new URL(".", import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "latex-figures-chunk-"));
try {
  // ---- the bundles, as web/build.ts makes them (the test build's defines)
  const define = { __SB_LATEX__: "true", __SB_LATEX_TEST__: "true", __SB_LATEX_HOSTS__: JSON.stringify(["127.0.0.1", "localhost"]) };
  const built = join(tmp, "built");
  for (const [entry, name] of [["worker.ts", "sagebrush-latex-worker.js"], ["engine/beamer.mjs", "sagebrush-latex-beamer.js"], ["engine/pythontex.mjs", "sagebrush-latex-pythontex.js"], ["engine/exam.mjs", "sagebrush-latex-exam.js"], ["engine/boxes.mjs", "sagebrush-latex-boxes.js"], ["engine/refnames.mjs", "sagebrush-latex-refnames.js"], ["engine/sageshow.mjs", "sagebrush-latex-sageshow.js"], ["engine/figures.mjs", "sagebrush-latex-figures.js"], ["engine/algorithms.mjs", "sagebrush-latex-algorithms.js"], ["engine/lists.mjs", "sagebrush-latex-lists.js"], ["engine/internals.mjs", "sagebrush-latex-internals.js"], ["engine/programming.mjs", "sagebrush-latex-programming.js"], ["engine/tables.mjs", "sagebrush-latex-tables.js"], ["engine/lengths.mjs", "sagebrush-latex-lengths.js"], ["bib.ts", "sagebrush-latex-bib.js"], ["engine/natbib.mjs", "sagebrush-latex-natbib.js"]]) {
    const r = await Bun.build({ entrypoints: [join(here, entry)], outdir: built, naming: name, target: "browser", format: "esm", minify: true, define, plugins: algorithmPlugins(entry) });
    if (!r.success) throw new Error("bundling " + entry + ": " + r.logs.join("; "));
  }
  const examFile = join(built, "sagebrush-latex-exam.js");
  writeFileSync(examFile, "self.examLoaded = true;\n" + readFileSync(examFile, "utf8"));
  const boxesFile = join(built, "sagebrush-latex-boxes.js");
  writeFileSync(boxesFile, "self.boxesLoaded = true;\n" + readFileSync(boxesFile, "utf8"));
  // (the site's shared KaTeX, sagebrush-math.js, as the worker imports it: renderToString and the layout tree)
  const katexPath = join(here, "..", "..", "node_modules", "katex", "dist", "katex.mjs");
  writeFileSync(join(built, "sagebrush-math.js"), `import k from ${JSON.stringify(pathToFileURL(katexPath).href)};\nexport const renderToString = k.renderToString;\nexport const __renderToHTMLTree = k.__renderToHTMLTree;\n`);
  // (the math fix-ups' chunk: a label KaTeX can't typeset asks for it, #18158; the journals' and the front
  //  matter's, for AASTeX's bibliography, with natbib's above)
  const more = ["mathfix:math", "journals", "frontmatter", "redraw"].map((x) => x.split(":")).map(([m, name = m]) => [m, `sagebrush-latex-${name}.js`]);
  for (const [m, name] of more) {
    const r = await Bun.build({ entrypoints: [join(here, "engine", m + ".mjs")], outdir: built, naming: name, target: "browser", format: "esm", minify: true, define });
    if (!r.success) throw new Error("bundling " + m + ": " + r.logs.join("; "));
  }
  // (whether it came, and whether it drew an edit in part: engine/redraw.mjs says "part" at that)
  const redrawFile = join(built, "sagebrush-latex-redraw.js"), redrawCode = readFileSync(redrawFile, "utf8"), said = redrawCode.replaceAll(/(["`])part\1/g, '(self.redrawn="part")');
  if (said === redrawCode) throw new Error("the redraw chunk doesn't say part");
  writeFileSync(redrawFile, "self.redrawLoaded = true;\n" + said);
  const FAILS = 'throw new Error("HTTP 404");\n';

  // A request or sequence of requests to a fresh bundled worker: {fail: [chunk file names whose import fails]} -> the worker's reply
  let n = 0;
  const log = [], loads = (f) => log.filter((x) => x === f || x === "render").join(" ");
  async function ask(msg, { fail = [] } = {}) {
    const dir = join(tmp, "case" + ++n); mkdirSync(dir);
    for (const f of ["sagebrush-latex-worker.js", "sagebrush-latex-beamer.js", "sagebrush-latex-pythontex.js", "sagebrush-latex-refnames.js", "sagebrush-latex-sageshow.js", "sagebrush-latex-figures.js", "sagebrush-latex-algorithms.js", "sagebrush-latex-exam.js", "sagebrush-latex-boxes.js", "sagebrush-latex-lists.js", "sagebrush-latex-internals.js", "sagebrush-latex-programming.js", "sagebrush-latex-tables.js", "sagebrush-latex-lengths.js", "sagebrush-latex-bib.js", "sagebrush-latex-natbib.js", "sagebrush-math.js"]) {
      if (fail.includes(f)) writeFileSync(join(dir, f), FAILS); else copyFileSync(join(built, f), join(dir, f));
      // (each import noted, a failing one's too, and below the first render: the worker reads `cold` just before it)
      writeFileSync(join(dir, f), `globalThis.sbLog.push(${JSON.stringify(f.replace(/^sagebrush-(latex-)?|\.js$/g, ""))});\n` + readFileSync(join(dir, f), "utf8"));
    }
    for (const [, f] of more) if (fail.includes(f)) writeFileSync(join(dir, f), FAILS); else copyFileSync(join(built, f), join(dir, f));
    log.length = 0; globalThis.sbLog = log;
    const seen = (d) => Object.defineProperty(d, "cold", { get() { log.push("render"); return false; } });
    const out = [];
    const worker = pathToFileURL(join(dir, "sagebrush-latex-worker.js")).href;
    Object.defineProperty(globalThis, "self", { value: { location: { href: worker }, postMessage: (m) => out.push(m) }, configurable: true, writable: true });
    await import(worker);
    if (!Array.isArray(msg)) {
      await self.onmessage({ data: seen({ doc: 1, rev: 1, ...msg }) });
      return out[0];
    }
    for (const [i, data] of msg.entries()) await self.onmessage({ data: seen({ doc: i + 1, rev: 1, ...data }) });
    return out.filter((r) => !r.checkOnly);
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
    // (a table in a question: the exam's chunk, then the tables')
    for (const head of ["", "%".repeat(1024) + "\n"]) {
      const both = await ask({ text: head + "\\documentclass{exam}\n\\begin{document}\\begin{questions}\\question[2] A \\begin{tabular}{l}cellone\\end{tabular}\\end{questions}\\end{document}" });
      check("exam-table" + (head ? "-late" : ""), both?.ok && /class="exam-question"[^]*<table[^]*cellone/.test(html(both)) && !html(both).includes("[table]") && !probs(both).length, both);
    }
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

  // ---- the lists' chunk, fetched before the first render or, when the text's start doesn't declare it, after it
  {
    const l = (pad) => "\\documentclass{article}\n" + pad + "\\usepackage[shortlabels]{enumitem}\\usepackage{calc}\\newcounter{n}\\setcounter{n}{3*4+1}\n\\begin{document}\n\\begin{enumerate}[(a)]\\item A\\label{a}\\end{enumerate}See \\ref{a}, \\arabic{n}.\n\\end{document}\n";
    const text = (rep) => html(rep).replace(/<[^>]+>/g, "").replace(/\s+/g, "");
    const early = await ask({ text: l("") }), late = await ask({ text: l("%" + "x".repeat(5000) + "\n") }), none = await ask({ text: l("") }, { fail: ["sagebrush-latex-lists.js"] });
    check("lists: labels and calc from the chunk, preloaded or asked for", text(early) === "(a)ASee(a),13." && text(late) === text(early), [text(early), text(late)]);
    check("lists: a chunk that failed: LaTeX's labels and one notice", /1\.A/.test(text(none)) && (html(none).match(/could not be loaded/g) || []).length === 1, text(none));
  }

  // ---- LaTeX's own programming commands (engine/internals.mjs): preloaded by name, asked for where one is reached another way
  {
    const src = (c) => "\\documentclass{article}\n\\makeatletter\\def\\sec{" + c + "{section}{1}{0pt}{2ex}{1ex}{\\bfseries}}\\makeatother\n\\begin{document}\n\\sec{Seen}Text.\n\\end{document}\n";
    const by = src("\\@startsection"), other = src("\\csname @startsection\\endcsname"), text = (rep) => html(rep).replace(/<[^>]+>/g, "").replace(/\s+/g, "");
    const early = await ask({ text: by }), late = await ask({ text: other }), none = await ask({ text: by }, { fail: ["sagebrush-latex-internals.js"] });
    check("internals: a heading by \\@startsection, preloaded or asked for", text(early) === "1SeenText." && html(early) === html(late), [html(early), html(late)]);
    const cols = await ask({ text: doc("\\begin{columns}\\begin{column}{.5\\textwidth}L\\end{column}\\begin{column}{.5\\textwidth}R\\end{column}\\end{columns}") });
    check("columns outside beamer: drawn, their code asked for", (html(cols).match(/class="minipage col-c"/g) || []).length === 2 && /class="bcols/.test(html(cols)), html(cols));
    check("internals: a chunk that failed: one notice, the text kept", /Seen/.test(text(none)) && /Text\./.test(text(none)) && (html(none).match(/could not be loaded/g) || []).length === 1, text(none));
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
      check("bundled-named-" + name, rep?.ok && ps.length === 1 && why.test(ps[0].name) && /class="placeholder">\[tikzpicture: /.test(h) && !/rendering failed|renderErrors|could not be loaded/.test(h) && !rep.stats?.renderErrors && !probs(rep).some((p) => p.kind === "mathfix"), { problems: probs(rep), renderErrors: rep?.stats?.renderErrors, h: h.slice(0, 300) });
    }
    // (#18158: a node's text only the math fix-ups repair, \mbox{abc}, and nothing in the text that fetches them early: the
    //  label asks for their chunk, the worker loads it, and the picture is drawn, nothing said)
    const fx = await ask({ text: doc("A " + pic("\\node at (0,0) {$\\mbox{abc}$};") + " B", B) });
    check("bundled-label-math-fixups", fx?.ok && /class="tikz"/.test(html(fx)) && !/class="placeholder"/.test(html(fx)) && /abc/.test(html(fx)) && !probs(fx).length, { problems: probs(fx), h: html(fx).slice(0, 300) });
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

  // ---- the tables' chunk: a table made by a macro (so nothing is fetched early) drawn by the first response, with a
  // picture in a cell; one a PythonTeX result makes; without the chunk a placeholder and a notice, kept under the
  // figures'; and never fetched for a document without a table
  {
    const file = "sagebrush-latex-tables.js", missing = (rep) => probs(rep).filter((p) => p.kind === "tables").length;
    const tab = (cell) => "\\B{tabular}{r@{:}l}\\multicolumn{2}{c}{Head}\\\\ 1 & " + cell + "\\E{tabular}";
    const ok = await ask({ text: doc("A " + tab("two " + pic("\\draw (0,0) -- (1,1);")) + " B", B) });
    check("tables-first-response", ok?.ok && !probs(ok).length && /<td colspan="3" class="al-c"[^>]*>Head<\/td>/.test(html(ok)) && html(ok).includes('class="tikz"') && !html(ok).includes("placeholder"), { problems: probs(ok), h: html(ok).slice(0, 600) });
    const declared = await ask([{ text: doc("\\begin{longtable}{l}x\\end{longtable}") }, { text: doc("\\begin{tabularx}{\\textwidth}{X}y\\end{tabularx}") }]);
    check("tables-declared", declared.length === 2 && declared.every((r) => r.ok && /<table class="tabular"/.test(html(r)) && !probs(r).length), declared.map(probs));
    const py = await ask({ text: pyDoc, sage: { wrapper: WRAPPER_VERSION, saved: saved(pyDoc, ["\\begin{tabular}{l}RESULT\\end{tabular}"]) } });
    check("tables-pythontex", py?.ok && /<td class="al-l">RESULT<\/td>/.test(html(py)) && !probs(py).length, { problems: probs(py), h: html(py).slice(0, 300) });
    // (a code item, and natbib's settings, that the text doesn't show: their chunks come after the first look, and the
    //  document is read again with them, the item's code and the setting as if they had been there)
    const cs = (n) => "\\csname " + n + "\\endcsname";
    const lateItem = await ask({ text: doc("A " + cs("sage") + "{1+1} B") });
    check("late-code-item", lateItem?.ok && lateItem.check?.sage?.length === 1 && lateItem.check.sage[0].err == null && !probs(lateItem).length, { sage: lateItem?.check?.sage, problems: probs(lateItem), h: html(lateItem).slice(0, 300) });
    const nat = await ask({ text: doc("X \\citep{k}. \\begin{thebibliography}{9}\\bibitem[Ann(2001)]{k} Ann.\\end{thebibliography}", cs("usepackage") + "{natbib}" + cs("setcitestyle") + "{numbers,round}") });
    check("late-natbib-setting", nat?.ok && html(nat).replace(/<[^>]*>/g, "").includes("X (1).") && !probs(nat).length, { problems: probs(nat), h: html(nat).slice(0, 300) });
    // (the setting decides the rest: read before the chunks after natbib's are asked for, and before a saved result is read back)
    const plainOf = (r) => html(r).replace(/<[^>]*>/g, "").replace(/\s+/g, " "), nats = cs("usepackage") + "{natbib}" + cs("setcitestyle") + "{numbers,round}";
    const first = await ask({ text: doc("\\def\\drop#1{}\\ifx\\natexlab\\drop\\B{tabular}{l}Paper\\E{tabular} " + cs("sage") + "{1+1}\\fi", B + nats) });
    check("late-natbib-then-the-rest", first?.ok && html(first).includes("<table") && html(first).includes("Paper") && first.check.sage.length === 1 && first.check.sage[0].err == null && !probs(first).length, { sage: first?.check?.sage, problems: probs(first), h: html(first).slice(0, 300) });
    const pyNat = doc("\\py{1+1} See \\citep{k}. \\begin{thebibliography}{9}\\bibitem[Ann(2001)]{k} Ann.\\end{thebibliography}", "\\usepackage{pythontex}" + nats);
    const back = await ask({ text: pyNat, sage: { wrapper: WRAPPER_VERSION, saved: saved(pyNat, ["2"]) } });
    check("late-natbib-and-a-saved-result", back?.ok && plainOf(back).includes("2 See (1).") && !probs(back).length, { problems: probs(back), h: plainOf(back).slice(0, 300) });
    const ach = await ask({ text: "\\documentclass{achemso}\\setcitestyle{numbers}\\begin{document}Year 2001\\natexlab{a}.\\end{document}" });
    check("achemso-setting-in-a-fresh-worker", ach?.ok && plainOf(ach).includes("Year 2001."), plainOf(ach).slice(0, 300));
    // (the parts that didn't load: the code said not read, natbib said once, a picture's own \label known, in a style too)
    const noCode = await ask({ text: doc("\\sage{1+1}") }, { fail: ["sagebrush-latex-sageshow.js"] });
    check("code-not-loaded", noCode?.ok && noCode.check.sage[0].err === "unread" && /could not be loaded/.test(html(noCode)), noCode?.check);
    const noNat = await ask({ text: doc("X", "\\usepackage{natbib}\\setcitestyle{numbers}") }, { fail: ["sagebrush-latex-natbib.js"] });
    check("natbib-not-loaded-said-once", noNat?.ok && html(noNat).split("could not be loaded").length === 2, html(noNat).slice(0, 400));
    const noPic = await ask({ text: doc("\\section{Test}\\tikzset{l/.style={label=above:{\\label{x}}}}\\begin{tikzpicture}\\node[l] {A};\\end{tikzpicture} See \\ref{x}.") }, { fail: ["sagebrush-latex-figures.js"] });
    check("figures-not-loaded-a-style's-label", noPic?.ok && plainOf(noPic).includes("See 1."), plainOf(noPic).slice(0, 300));
    // (a table in an \\input, which the text doesn't declare: its \\cite has its entry in the .bbl made from the .bib, and an
    //  overlay command in a cell asks for beamer's chunk, in the first response)
    const known = [["/p/main.bbl", { absent: true }], ["/p/refs.bib", { text: "@book{knuth, author={Donald Knuth}, title={The Book}, publisher={AW}, year=1984}\n@book{other, author={Ann Other}, title={Uncited}, publisher={AW}, year=1990}\n" }], ["/p/tab.tex", { text: "\\begin{tabular}{l}See \\cite{knuth} \\only<1>{OVER}\\end{tabular}\n" }]];
    const inp = await ask({ text: "\\documentclass{article}\n\\usepackage{beamerarticle}\n\\begin{document}\nHi \\input{tab}\n\\bibliographystyle{plain}\\bibliography{refs}\n\\end{document}\n", inputs: { docPath: "/p/main.tex", version: 1, known } });
    const it = html(inp).replace(/<[^>]*>/g, "");
    check("tables-in-an-input-cite-and-overlay", inp?.ok && /See \[1\]/.test(it) && it.includes("Donald Knuth") && !it.includes("Ann Other") && it.includes("OVER") && !probs(inp).some((p) => p.name === "only" || p.name === "knuth"), { problems: probs(inp), it: it.slice(0, 400) });
    // (natbib's chunk fetched after the first render, its \\usepackage past where the text is looked at for one, and the style
    //  in a macro: the .bbl made again in that style, in the first response)
    const lateNat = await ask({ text: "\\documentclass{article}\n" + "% filler\n".repeat(600) + "\\usepackage[round]{natbib}\\newcommand{\\bst}{plainnat}\n\\begin{document}\nSee \\citep{knuth}.\n\\bibliographystyle{\\bst}\\bibliography{refs}\n\\end{document}\n", inputs: { docPath: "/p/main.tex", version: 1, known } });
    check("bundled-natbib-late-and-its-style", lateNat?.ok && html(lateNat).replace(/<[^>]*>/g, "").includes("See (Knuth, 1984).") && loads("natbib").startsWith("render natbib"), { log, h: html(lateNat).replace(/<[^>]*>/g, "").slice(0, 300), problems: probs(lateNat) });
    const failed = await ask({ text: doc("A " + tab("two") + " B " + pic("\\draw (0,0) -- (1,1);"), B) }, { fail: [file] });
    check("tables-failed", failed?.ok && missing(failed) === 1 && /The tables could not be loaded \(HTTP 404\)/.test(html(failed)) && html(failed).includes('class="placeholder">[table]') && html(failed).includes('class="tikz"'), { problems: probs(failed), h: html(failed).slice(0, 400) });
    // (fetched before the first render when the text has a table, after it when only the expansion makes one, never for
    //  a document without one: an environment of a longer name, a listing, a comment, a macro never used)
    for (const [name, body, pre, want] of [
      ["declared", "\\begin{tabular}{l}x\\end{tabular}", "", "tables render"], ["declared-longtable", "\\%\\\\\\begin{longtable}{l}x\\end{longtable}", "", "tables render"],
      ["by-a-macro", "\\T", "\\newcommand{\\T}{\\begin{tabular}{l}x\\end{tabular}}\n", "render tables"],
      ["unused-macro", "x", "\\newcommand{\\T}{\\begin{tabular}{l}x\\end{tabular}}\n", "render"],
      ["longer-name", "\\begin{tabularnote}plain\\end{tabularnote}", "\\newenvironment{tabularnote}{Start}{End}\n", "render"],
      ["quoted", "\\verb|\\begin{tabular}| \\verb*+\\begin{longtable}+\n\\begin{verbatim}\n\\begin{tabular}{l}\n\\end{verbatim}\n% \\begin{tabular}", "", "render"],
    ]) { const r = await ask({ text: doc(body, pre) }); check("tables-fetch-" + name, r?.ok && loads("tables") === want, [log, want]); }
    // (a table a PythonTeX result makes: its \\cite's entry in the first response too)
    const pyc = "\\documentclass{article}\n\\usepackage{pythontex}\n\\begin{document}\n\\py{show()}\n\\bibliographystyle{plain}\\bibliography{refs}\n\\end{document}\n";
    const pc = await ask({ text: pyc, sage: { wrapper: WRAPPER_VERSION, saved: saved(pyc, ["\\begin{tabular}{l}See \\cite{knuth}\\end{tabular}"]) }, inputs: { docPath: "/p/main.tex", version: 1, known } }), pt = html(pc).replace(/<[^>]*>/g, "");
    check("tables-pythontex-cite", pc?.ok && /See \[1\]/.test(pt) && pt.includes("Donald Knuth") && !pt.includes("Ann Other"), { problems: probs(pc), pt: pt.slice(0, 300) });
    // (a \\cite only a chunk's render brings makes the .bbl again: the chunk its new entry needs comes too (a journal's name,
    //  \\apj in AASTeX), and a chunk that failed before it is still said, once)
    const kj = [["/p/main.bbl", { absent: true }], ["/p/refs.bib", { text: "@article{knuth, author={Donald Knuth}, title={The Paper $\\mathds{1}$}, journal={\\apj}, year=1984}\n" }]];
    const aas = pyc.replace("{article}", "{aastex631}").replace("\\py{show()}", "\\py{show()} " + pic("\\draw (0,0) -- (1,1);")).replace("\\begin{document}", "\\usepackage{tikz}\n" + B + "\\begin{document}");
    const late = (opt) => ask({ text: aas, sage: { wrapper: WRAPPER_VERSION, saved: saved(aas, ["See \\cite{knuth}"]) }, inputs: { docPath: "/p/main.tex", version: 1, known: kj } }, opt);
    const jr = await late(), jt = html(jr).replace(/<[^>]*>/g, "");
    check("late-cite-entry-chunk", jr?.ok && jt.includes("Donald Knuth") && /ApJ|Astrophysical Journal/.test(jt) && !/\bapj\b/.test(jt) && jt.includes("\u{1d7d9}") && !probs(jr).length, { problems: probs(jr), jt: jt.slice(0, 500) });
    // (and a \\nocite{*} such a render brings: every entry, in the first response)
    const all = await ask({ text: pyc, sage: { wrapper: WRAPPER_VERSION, saved: saved(pyc, ["Text \\nocite{*}"]) }, inputs: { docPath: "/p/main.tex", version: 1, known } }), at = html(all).replace(/<[^>]*>/g, "");
    check("late-nocite-all", all?.ok && at.includes("Donald Knuth") && at.includes("Ann Other") && !probs(all).length, { problems: probs(all), at: at.slice(0, 300) });
    const jf = await late({ fail: ["sagebrush-latex-figures.js"] }), ft = html(jf).replace(/<[^>]*>/g, "");
    check("late-cite-failed-chunk-said", jf?.ok && ft.includes("Donald Knuth") && ft.split("could not be loaded").length === 2 && probs(jf).filter((p) => p.kind === "figures").length === 1, { problems: probs(jf), ft: ft.slice(0, 500) });
    const plain = await ask({ text: doc("plain % \\begin{tabular}{l}x\\end{tabular}\n$\\begin{array}{c}1\\end{array}$") }, { fail: [file] });
    check("tables-not-needed", plain?.ok && !probs(plain).length, probs(plain));
  }

  // ---- the lengths' chunk: a length declared in the text, and one made where the text doesn't show it, in the first
  // response, in a table's columns too; without the chunk a notice and the rest of the document; and never fetched for
  // LaTeX's own lengths set and plain widths
  {
    const file = "sagebrush-latex-lengths.js", missing = (rep) => probs(rep).filter((p) => p.kind === "lengths").length;
    const L = (mk) => mk + "{\\tw}\\setlength{\\tw}{20pt}A\\rule{2\\tw}{1pt} B \\begin{tabular}{p{3\\tw}}x\\end{tabular}";
    for (const [name, b, want] of [["declared", L("\\newlength"), ["40", "60"]], ["hidden", "A\\rule{2\\fboxsep}{1pt}\\begin{tabular}{p{3\\fboxsep}}x\\end{tabular}", ["6", "9"]]]) {
      const r = await ask({ text: doc(b) });
      check("lengths-" + name, r?.ok && !probs(r).length && want.every((w) => html(r).includes("width:" + w + ".00pt")), { problems: probs(r), h: html(r).slice(0, 500) });
    }
    // (so are the boxes with a width of their own, saved boxes and \char; minipage isn't: lengths-not-needed)
    const boxed = await ask({ text: doc("\\newsavebox{\\q}\\sbox{\\q}{In}\\usebox{\\q}\\makebox[2cm][r]{M}\\parbox{3cm}{P}\\raisebox{2pt}{R}\\char65") });
    check("lengths-boxes", boxed?.ok && !probs(boxed).length && /In.*width:56\.91pt;text-align:right">M.*class="parbox.*>P.*bottom:2\.00pt">R.*A/s.test(html(boxed)), { problems: probs(boxed), h: html(boxed).slice(0, 700) });
    // (what only a test or a number reads, or what is left out, asks for the programming chunk as well)
    for (const [name, b, want] of [["left-out", "A\\iffalse\\ifdim1pt<2pt B\\else C\\fi D\\fi E", /AE/], ["strcmp", "\\setcounter{part}{2}\\ifnum\\pdfstrcmp{II}{\\thepart}=0\\relax Same\\else Other\\fi", />\s*Same/], ["not-same", "A \\ifnum\\pdfstrcmp{b}{a}=0 Same\\else Different\\fi End", /A Different\s*End/], ["tolerance", "A \\ifnum\\tolerance>0 Positive\\else Low\\fi", /A Positive/]]) {
      const r = await ask({ text: doc(b) });
      check("programming-" + name, r?.ok && !probs(r).length && want.test(html(r)) && !/Other|B|C|Low/.test(html(r).replace(/<[^>]*>/g, "")), { problems: probs(r), h: html(r).slice(0, 500) });
    }
    const failed = await ask({ text: doc(L("\\newlength")) }, { fail: [file] });
    check("lengths-failed", failed?.ok && missing(failed) === 1 && /The document's lengths could not be loaded \(HTTP 404\)/.test(html(failed)) && />x<\/td>/.test(html(failed)), { problems: probs(failed), h: html(failed).slice(0, 500) });
    const plain = await ask({ text: doc("\\setlength{\\parindent}{0pt}\\setlength{\\tabcolsep}{4pt}\\rule{.5\\linewidth}{1pt}\\vspace{2ex}\\hspace*{1em}\\begin{minipage}{5cm}a\\end{minipage}\\begin{tabular}{p{.5\\textwidth}}b\\end{tabular}") }, { fail: [file] });
    check("lengths-not-needed", plain?.ok && !probs(plain).length, probs(plain));
  }

  // ---- a long document's edits, drawn in part by a chunk of its own: the reply is a fresh worker's; without the chunk
  //  too, with nothing to say; and a short document doesn't fetch it
  {
    const line = (i) => "Paragraph " + i + " with $x_{" + i + "}$ and some more words to fill it.\n\n", long = doc(Array.from({ length: 2000 }, (_, i) => line(i)).join("")), edited = long.replace("Paragraph 900 ", "Paragraph \\emph{900} ");
    const what = (r) => JSON.stringify([r?.items, r?.check]);
    const fresh = await ask({ text: edited });
    check("redraw-first", fresh?.ok && self.redrawLoaded && !self.redrawn && !probs(fresh).length && html(fresh).includes("900"), [self.redrawLoaded, self.redrawn, probs(fresh), fresh?.items?.length, html(fresh).slice(-300)]);
    for (const [name, fail] of [["edit", []], ["failed", ["sagebrush-latex-redraw.js"]]]) {
      const r = await ask([{ text: long, doc: 1 }, { text: edited, doc: 1 }], { fail });
      check("redraw-" + name, r.length === 2 && what(r[1]) === what(fresh) && (self.redrawn === "part") === !fail.length, [r.length, self.redrawn, what(r[1]).slice(0, 300)]);
    }
    const short = await ask({ text: doc(line(1)) });
    check("redraw-not-needed", short?.ok && !self.redrawLoaded, short);
  }

  // ---- LaTeX's picture environment, a code item's result and \cref and \nameref: each chunk on demand, in the first
  //  response, whether the text shows it or only the expansion does; one that failed to load said, the rest shown
  {
    const picture = doc("A \\begin{picture}(20,20)\\put(0,0){\\line(1,0){20}}\\end{picture} B");
    const p1 = await ask({ text: picture });
    check("bundled-latex-picture", /class="picture"/.test(html(p1)) && !probs(p1).length, [html(p1).slice(0, 300), probs(p1)]);
    const refs = "\\section{Intro}\\label{s}See \\cref{s}, \\Cref{s} and \\nameref{s}.", names = (r) => html(r).replace(/<[^>]+>/g, "");
    const r1 = await ask({ text: doc(refs, "\\usepackage{hyperref,cleveref}\n") }), r2 = await ask({ text: doc("\\section{Intro}\\label{s}\\x{s}.", "\\usepackage{hyperref,cleveref}\n\\expandafter\\let\\expandafter\\x\\csname cref\\endcsname\n") });
    check("bundled-reference-names", names(r1).includes("See section 1, Section 1 and Intro.") && names(r2).includes("section 1.") && !probs(r1).length, [names(r1), names(r2), probs(r1)]);
    // (a footnote's own format, in the same chunk, however it is given; the plain number if the chunk can't be loaded)
    const fmt = "\\renewcommand{\\thefootnote}{\\fnsymbol{footnote}}A\\footnote{x}", marks = (r) => names(r).replace(/\s/g, "");
    const n1 = await ask({ text: doc(fmt) }), n2 = await ask({ text: doc("\\expandafter\\def\\csname the\\f\\endcsname{*}A\\footnote{x}", "\\newcommand{\\f}{footnote}\n") }), n3 = await ask({ text: doc(fmt) }, { fail: ["sagebrush-latex-refnames.js"] });
    check("bundled-footnote-formats", marks(n1).includes("A\u2217\u2217x") && marks(n2).includes("A**x") && !probs(n1).length && marks(n3).includes("A11x") && probs(n3).filter((p) => p.kind === "refnames").length === 1, [names(n1), names(n2), names(n3), probs(n1), probs(n3)]);
    const code = doc("A \\sage{1+1} B $x=\\sage{2}$"), keep = { wrapper: WRAPPER_VERSION, saved: saved(code, ["TWO", "7"]) };
    const c1 = await ask({ text: code, sage: keep }), c2 = await ask({ text: doc("A \\s{ge}{1+1} B", "\\newcommand{\\s}[2]{\\csname sa#1\\endcsname{#2}}\n") });
    check("bundled-code-results", html(c1).includes("TWO") && html(c1).includes("7") && /sagechip/.test(html(c2)) && !probs(c1).length, [html(c1).slice(0, 400), html(c2).slice(0, 300), probs(c1)]);
    const f1 = await ask({ text: code, sage: keep }, { fail: ["sagebrush-latex-sageshow.js"] }), f2 = await ask({ text: doc(refs) }, { fail: ["sagebrush-latex-refnames.js"] });
    check("bundled-failed-chunks-said", probs(f1).filter((p) => p.kind === "sageshow").length === 1 && html(f1).includes("could not be loaded") && html(f1).includes("A ") && probs(f2).filter((p) => p.kind === "refnames").length === 1 && html(f2).includes("Intro"), [probs(f1), probs(f2), html(f2).slice(0, 300)]);
  }

  // ---- algorithms are installed on demand, including a failed import beside a later picture
  {
    const file = "sagebrush-latex-algorithms.js";
    const body = "\\begin{algorithm}\\caption{Fetch}\\begin{algorithmic}[1]\\State ready\\end{algorithmic}\\end{algorithm}";
    const pre = "\\usepackage{algorithm,algpseudocode}\n";
    const plain = await ask({ text: doc("plain") }, { fail: [file] });
    check("algorithms-not-needed", plain?.ok && !probs(plain).length, probs(plain));
    const ok = await ask({ text: doc(body, pre) });
    check("algorithms-first-response", ok?.ok && !probs(ok).length && html(ok).includes("Algorithm 1") && html(ok).includes("1:</span>") && html(ok).includes("ready"), ok);
    const probe = "\\ifdefined\\State LOADED\\else ABSENT\\fi";
    const [first, other, again] = await ask([
      { text: doc(probe + body, pre + "\\newcommand{\\State}{BAD}\n") },
      { text: doc(probe), reset: true },
      { text: doc(probe + body, pre.replace("usepackage", "RequirePackage")) },
    ]);
    check("algorithms-first-collision", first?.ok && probs(first).some((p) => p.kind === "redefined" && p.name === "State") &&
      html(first).includes("LOADED") && html(first).includes("1:</span>") && !html(first).includes("BAD"), first);
    check("algorithms-other-document", other?.ok && html(other).includes("ABSENT") && !probs(other).length, other);
    check("algorithms-warm-reload", again?.ok && html(again).includes("LOADED") && html(again).includes("1:</span>") && !probs(again).length, again);
    const py = doc(body.replace("ready", "\\py{read()}"), pre + "\\usepackage{pythontex}\n");
    const result = await ask({ text: py, sage: { wrapper: WRAPPER_VERSION, saved: saved(py, ["\\Return done"]) } });
    check("algorithms-pythontex", result?.ok && html(result).includes("1:</span>") && html(result).includes(`<span class="b">return</span>`) &&
      html(result).split("done").length === 2 && !probs(result).length, result);
    const failed = await ask({ text: doc(body + pic("\\draw (0,0) -- (1,1);"), pre + B) }, { fail: [file] });
    check("algorithms-failed-kept-under-figures", failed?.ok && probs(failed).filter((p) => p.kind === "algorithms").length === 1 &&
      html(failed).includes("Algorithms could not be loaded") && html(failed).includes("ready") && html(failed).includes('class="tikz"'), failed);
  }
  // ---- the TeX-programming chunk, its commands registered with the running worker's machine: ifthen by a macro (nothing
  // fetched early), \uppercase, and a loop that makes a table, which then asks for the tables' chunk; all in the first
  // response; a failed fetch is said; not fetched for a document without any
  {
    const file = "sagebrush-latex-programming.js", txt = (r) => html(r).replace(/<[^>]*>/g, "");
    const src = doc("\\ifthenelse{\\equal{a}{a}}{\\uppercase{same}}{other} \\newcount\\i \\i=0 \\loop\\advance\\i 1 [\\the\\i]\\ifnum\\i<3 \\repeat \\MakeUppercase{\\T}", "\\def\\U{\\usepackage}\\U{ifthen}\\def\\T{\\begin{tabular}{l}cell\\end{tabular}}");
    const ok = await ask({ text: src });
    check("programming-first-response", ok?.ok && !probs(ok).length && /SAME +\[1\]\[2\]\[3\]/.test(txt(ok)) && /<td[^>]*>CELL<\/td>/.test(html(ok)), { problems: probs(ok), t: html(ok).slice(0, 500) });
    const failed = await ask({ text: src }, { fail: [file] });
    check("programming-failed", failed?.ok && /TeX programming \(counters, loops, tests\) could not be loaded \(HTTP 404\)/.test(html(failed)), { problems: probs(failed), t: txt(failed).slice(0, 300) });
    const plain = await ask({ text: doc("\\newcounter{n}\\stepcounter{n}\\arabic{n}") }, { fail: [file] });
    check("programming-not-needed", plain?.ok && !probs(plain).length, probs(plain));
  }
  // ---- the lists' and counters' chunk: a document's own section format, asked for by the render (\def, so nothing is
  // fetched early), and a computed counter, read as the document is expanded again; both in the first response; a failed
  // fetch keeps LaTeX's own numbers and says so; not fetched for a document without either
  {
    const file = "sagebrush-latex-lists.js", src = doc("\\def\\thesection{\\Roman{section}}\\section{S}\\label{s}See \\ref{s}. \\newcounter{n}\\setcounter{n}{\\numexpr 6*7\\relax}\\arabic{n}."), txt = (r) => html(r).replace(/<[^>]*>/g, "");
    const ok = await ask({ text: src });
    check("lists-first-response", ok?.ok && !probs(ok).length && /See I\. +42\./.test(txt(ok)), { problems: probs(ok), t: txt(ok).slice(0, 300) });
    const failed = await ask({ text: src }, { fail: [file] });
    check("lists-failed", failed?.ok && /The lists and counters could not be loaded \(HTTP 404\)/.test(html(failed)) && /See 1\./.test(txt(failed)), { problems: probs(failed), t: txt(failed).slice(0, 300) });
    const plain = await ask({ text: doc("\\section{S}\\begin{enumerate}\\item a\\end{enumerate}\\setcounter{section}{4}") }, { fail: [file] });
    check("lists-not-needed", plain?.ok && !probs(plain).length, probs(plain));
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
