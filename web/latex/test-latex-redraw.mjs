// ci: web-browser/board-unit.2 order=139 runner=bun
// An edit in a long document is drawn from the place before it to where the page is as it was (engine/redraw.mjs), and
// the page is the one a render from the start gives: its pieces, problems, places in the source, counts and citations.
// Edits whose effects reach further (a label's number in a formula, a counter, an environment), the contents and the
// notes; then random documents and edits. (Here every document counts as long, and places are kept close together.)
//   bun web/latex/test-latex-redraw.mjs [SEED DOCS EDITS]
import katex from "katex";
import { Engine, installProgramming } from "./engine/pipeline.mjs";
import * as R from "./engine/render.mjs";

R.setKatex(katex.renderToString, katex.__renderToHTMLTree);
for (const f of ["RefNames", "Tables", "Natbib", "Lists", "Internals", "Lengths", "Mathfix", "Figures", "Redraw"]) R["install" + f](await import("./engine/" + f.toLowerCase() + ".mjs"));
// (before the programming chunk is there: no first pages of a text that needs it)
const looks = (text) => { const s = new Engine().start(text, {}); for (let k = 0; ; ) { const r = s.step(-1); if (r.chunks) k++; if (r.done) return [k, r.result.needProgramming, r.result.chunks[0]].join(); } };
const LOOKS = ["\\ifdim1pt<2pt Y\\else N\\fi", "Z"].map((x) => looks("\\documentclass{article}\\begin{document}" + x + "\n\n" + ("word ".repeat(320) + "\n\n").repeat(63) + "\\end{document}"));
// (and one that comes between two steps: the text read without it asks for it still, and the next run has it)
const between = new Engine(), begun = between.start("\\documentclass{article}\\begin{document}\\iffalse\\ifdim1pt>0pt A\\else B\\fi C\\fi D\n\n" + ("word ".repeat(320) + "\n\n").repeat(63) + "\\end{document}", {});
const LATE = [begun.step(0)];
installProgramming(await import("./engine/programming.mjs"));
while (!LATE.at(-1).done) LATE.push(begun.step(-1));
let n = 0, bad = 0;
const ok = (what, cond, more = "") => { n++; if (!cond) { bad++; console.log("FAIL " + what + (more ? "\n  " + String(more).slice(0, 700) : "")); } };
const show = (r) => JSON.stringify([r.chunks, r.chunkPos, r.problems, r.stats.outcome, r.stats.unknown, r.stats.formulas, r.stats.katexErrors, r.stats.katexErrorSamples, r.stats.labels, r.stats.refs, r.stats.toc, r.cites, r.imageRefs]);
const differ = (x, y) => { if (x === y) return ""; let i = 0; while (x[i] === y[i]) i++; return "got  " + x.slice(Math.max(0, i - 80), i + 200) + "\n  want " + y.slice(Math.max(0, i - 80), i + 200); };
const whole = (text, opts) => show(new Engine({ ...opts, keepFrom: Infinity }).update(text, { cold: true }));

ok("a chunk that comes between two steps", !LATE[0].done && !LATE.some((r) => r.chunks) && LATE.at(-1).result.needProgramming && between.update(between.text, {}).chunks[0] === '<div class="p">D</div>', LATE.at(-1).result.chunks[0]);
ok("no first pages before a chunk they need", LOOKS[0].startsWith("0,true,") && LOOKS[1] === '1,false,<div class="p">Z</div>', LOOKS);

// 1. (long enough for a place before the edits: what is read again, some forty paragraphs, counts as changed.) What
//    the edits below reach, and how much of the page is drawn: "part" (it met the old page again), "on" (to the
//    end) or "whole"
const par = (k) => "Paragraph " + k + " with some words, $x_{" + k + "}$ and more.\n\n";
const pars = (a, b) => Array.from({ length: b - a }, (_, i) => par(a + i)).join("");
const D = (body, pre = "") => "\\documentclass{article}\n\\usepackage{amsmath}" + pre + "\n\\newtheorem{thm}{Theorem}\n\\newenvironment{chap}{\\def\\w{in}}{}\n\\begin{document}\n" + body + "\\end{document}\n";
const eq = (k) => "\\begin{equation}\\label{" + k + "}z=1\\end{equation}\n\n";
const long = "\\tableofcontents\n\\section{One}\n" + pars(0, 130) + eq("a") + "\\begin{chap}\n\n" + pars(130, 230) + "\\end{chap}\n\n\\section{Two}\n" + pars(230, 400);
const EDITS = [
  ["a letter", D(long), "Paragraph 90 ", "Paragraph 90x ", "part"],
  ["a letter in the author's environment", D(long), "Paragraph 190 ", "Paragraph 190x ", "part"],
  ["a formula more", D(long), "Paragraph 90 with", "Paragraph 90 $y$ with", "part"],
  ["a formula KaTeX can't draw", D(long), "$x_{90}$", "$\\frac{90}$", "part"],
  ["a formula KaTeX can't draw before others", D(long.replaceAll("$x_{3", "$\\frac{")), "$x_{90}$", "$\\frac{90}$", "part"],
  ["one of them mended", D(long.replaceAll("$x_{3", "$\\frac{").replace("$x_{90}$", "$\\frac{90}$")), "$\\frac{90}$", "$x_{90}$", null],
  ["a formula left open", D(long), "$x_{90}$", "$\\frac{90$", null],
  ["a paragraph less", D(long), par(90), "", "part"],
  ["a heading's words, in the contents", D(long), "\\section{Two}", "\\section{Two more}", "on"],
  ["a heading's words before another heading", D(long), "\\section{One}", "\\section{One more}", null],
  ["an equation more: another state to the end", D(long), par(90), par(90) + eq("b"), "on"],
  ["a label more", D(long), "Paragraph 90 ", "\\label{q}Paragraph 90 ", "on"],
  ["a macro of the environment around", D(long.replace("Paragraph 200 ", "\\w{} 200 ")), "\\def\\w{in}", "\\def\\w{out}", null],
  ["a problem before others", D(long.replace("Paragraph 300 ", "\\nosuch ")), "Paragraph 90 ", "Paragraph \\nosuch ", "part"],
  ["a note", D(long.replace("Paragraph 300 ", "Paragraph\\footnote{N} ")), "Paragraph 90 ", "Paragraph\\footnote{M} ", "on"],
  ["a number that a later formula names", D(long.replace(par(300), "In $u_{\\ref{a}}$.\n\n")), "\\label{a}z", "\\label{a}\\tag{X}z", null],
  ["a number that an earlier formula names", D(long.replace(par(10), "In $u_{\\ref{a}}$.\n\n")), "\\label{a}z", "\\label{a}\\tag{X}z", null],
  ["the last paragraph, left open", D(long + "The end"), "Paragraph 90 ", "Paragraph 90x ", "part"],
  ["the size from there on", D(long), "Paragraph 90 ", "\\small Paragraph 90 ", "on"],
  ["a page break", D(long), par(90), par(90) + "\\newpage\n\n", "part"],
  ["an environment never ended", D(long), "\\end{chap}", "", "whole"],
  ["a citation more", D(long + "\\begin{thebibliography}{9}\\bibitem{k} K\\end{thebibliography}\n"), "Paragraph 90 ", "Paragraph \\cite{k} ", "on"],
  ["natbib's names", D(long.replace("Paragraph 300 ", "\\citet{k} ") + "\\begin{thebibliography}{9}\\bibitem[Kay(2001)]{k} K\\end{thebibliography}\n", "\\usepackage{natbib}"), "Paragraph 90 ", "Paragraph 90x ", "part"],
  ["something in the preamble", D(long), "{Theorem}", "{Satz}", null],
];
for (const [what, t, a, b, how] of EDITS) {
  const e = new Engine({ keepFrom: 0, step: 20 }), u = t.replace(a, () => b);
  ok(what + ": an edit", u !== t);
  e.update(t, { cold: true });
  const x = show(e.update(u, {})), y = whole(u), h = e.last?.how ?? "whole";
  ok(what, x === y, differ(x, y));
  if (how) ok(what + ": drawn " + how, h === how, h);
  const z = show(e.update(t, {})), w = whole(t);
  ok(what + ", taken back", z === w, differ(z, w));
}
// (what the page is given besides the text, a picture that came: not the old page's)
{
  const t = D(long.replace(par(300), "\\includegraphics{p.png}\n\n"), "\\usepackage{graphicx}"), url = "data:image/png;base64,AAAA", e = new Engine({ keepFrom: 0, step: 20, images: {} });
  e.update(t, { cold: true }); e.opts = { ...e.opts, images: { "p.png": url } };
  const u = t.replace("Paragraph 90 ", "Paragraph 90x "), x = show(e.update(u, {})), y = whole(u, { images: { "p.png": url } });
  ok("a picture that comes with an edit", x === y && y.includes(url), differ(x, y));
}
// (a picture's address made from its place in the source, the CLI's: each its new one)
{
  const t = D(long.replace(par(300), "\\includegraphics{p.png}\n\n"), "\\usepackage{graphicx}"), o = { images: { "p.png": "data:image/png;base64,AAAA" }, imageUrl: (v, w) => v + "-" + w.at }, e = new Engine({ ...o, keepFrom: 0, step: 20 });
  e.update(t, { cold: true });
  const u = t.replace("Paragraph 90 ", "Paragraph 90x "), x = show(e.update(u, {})), y = whole(u, o), at = (r) => /AAAA-(\d+)/.exec(r)?.[1];
  ok("a picture's address made from its place", x === y && +at(y) === +at(whole(t, o)) + 1, differ(x, y));
}
// (spaces and page breaks that the next one joins: no place between the two, wherever they stand; every place taken)
for (const [a, b] of [["\\vspace{3pt}\\addvspace{10pt}", "max(3.00pt,10.00pt)"], ["\\vspace{3pt}\n\n\\addvspace{10pt}", "max(3.00pt,10.00pt)"], ["\\newpage\n\n\\newpage", "newpage"]]) {
  let same = 0, n = 0;
  for (const step of [1, 7, 20]) for (const k of [91, 93, 96, 200, 299]) {
    const t = D(long.replace("Paragraph " + k + " ", a + "\n\nParagraph " + k + " ")), u = t.replace("Paragraph 90 ", "Paragraph 90x "), v = u.replace(a, ""), e = new Engine({ keepFrom: 0, step });
    e.update(t, { cold: true });
    for (const w of [u, v, t]) { n++; const y = whole(w); if (show(e.update(w, {})) === y && (w === v || y.includes(b))) same++; }
  }
  ok("joined: " + JSON.stringify(a), same === n, same + " of " + n);
}
{
  const W = (n) => "word ".repeat(n), P = W(320) + "\n\n", t = "\\documentclass{article}\\begin{document}" + P.repeat(33) + W(320) + "edit\n\n" + W(299) + "\n\n\\vspace{3pt}\\addvspace{10pt}\n\n" + P.repeat(33) + "\\end{document}", u = t.replace("edit", "edited"), e = new Engine();
  e.update(t, { cold: true }); const x = show(e.update(u, {})), y = whole(u); ok("a space that joins the one before, at the ordinary places", x === y && y.includes("max(3.00pt,10.00pt)"), differ(x, y));
}
// 2. in steps (Engine.start): what a step gives, the first pages, and an engine left as it was by drop. A step of no time
//    stops at each place it can
const stepped = (e, text, opts, stop = Infinity) => { const s = e.start(text, opts); for (let i = 0; i < stop; i++) { const r = s.step(-1); steps++; if (r.done) return r.result; } s.drop(); return null; };
let steps = 0;
{
  const big = D(long + "\\begin{chap}\n\n" + pars(400, 2000) + "\\end{chap}\n\n" + pars(2000, 2100)), e = new Engine({ keepFrom: 0 }), s = e.start(big), got = [];
  for (;;) { const r = s.step(-1); got.push(r); if (r.done) break; }
  const last = got.at(-1), looks = got.filter((r) => r.chunks);
  ok("steps: the result", show(last.result) === whole(big), differ(show(last.result), whole(big)));
  ok("steps: many, each with its place in the source", got.length > 40 && got.slice(0, -1).every((r) => r.done === false && r.at >= 0 && r.at <= big.length), got.length);
  ok("steps: the first pages once, early", looks.length === 1 && got.indexOf(looks[0]) < got.length / 2 && looks[0].chunks.length > 100 && looks[0].chunks.length < last.result.chunks.length && looks[0].chunks.every((c, i) => c === last.result.chunks[i] || /class="toc"/.test(c)), looks.map((l) => l.chunks.length));
  ok("steps: after the end, the same answer", s.step(9) === last);
  const u = big.replace("Paragraph 90 ", "Paragraph 90x "), v = u.replace("Paragraph 950 ", "\\section{S}\\label{a}Paragraph ");
  let same = 0, n = 0;
  for (const k of [1, 2, 3, 5, 9]) for (const [x, y] of [[u, v], [v, u]]) { n++; stepped(e, x, {}, k); if (show(e.update(y, {})) === whole(y)) same++; }
  ok("steps: dropped, then another edit", same === n, same + " of " + n);
  const a = e.start(u); a.step(-1); const b = e.update(v, {}); let said = ""; try { a.step(-1); } catch (x) { said = x.message; }
  ok("steps: an update drops the one before", said === "dropped" && show(b) === whole(v), said);
  const c = new Engine({}).start(D(long)), r = c.step(1); ok("steps: a short document in one", r.done && show(r.result) === whole(D(long)));
}

// (another engine's run between two steps: the first one's inputs, name and names are still its own)
{
  const inp = (job, words) => ({ jobname: job, files: new Map([["k", words]]), resolve: (n) => (n === "chapter" ? { key: "k" } : { why: "not found" }) });
  const t = (w) => D(pars(0, 900) + w + " \\jobname. \\input{chapter}\n\n"), a = new Engine({ keepFrom: 0 }), b = new Engine({ keepFrom: 0 });
  const x = a.start(t("First"), { inputs: inp("book", "Chapter text.") }), y = b.start(t("Second"), { inputs: inp("notes", "Other words.") }), got = [null, null]; let turns = 0;
  while (!got[0] || !got[1]) { turns++; [x, y].forEach((s, i) => { if (!got[i]) { const r = s.step(-1); if (r.done) got[i] = r.result; } }); new Engine().update("\\documentclass{article}\\begin{document}\\newcommand{\\own}{o}\\own\\end{document}", {}); }
  ok("steps of two engines in turn", turns > 10 && got[0].chunks.at(-1).includes("First book. Chapter text.") && got[1].chunks.at(-1).includes("Second notes. Other words."), [turns, got[0].chunks.at(-1), got[1].chunks.at(-1)]);
}

// (a short document keeps nothing)
{ const e = new Engine(); e.update(D(long), { cold: true }); ok("a short document keeps no places", !e.last); }

// 3. random documents and edits, at once, and in steps after another edit begun and dropped
{
  let s = +(process.argv[2] ?? 5);
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; }, ri = (k) => Math.floor(rnd() * k), ch = (a) => a[ri(a.length)];
  const WORDS = ["alpha", "beta", "$x^2$", "\\emph{gamma}", "delta--epsilon", "\\textbf{zeta}", "$\\frac{a}{b}$", "\\zz", "eta"];
  const words = (k) => Array.from({ length: k }, () => ch(WORDS)).join(" ");
  let L = 0; const lab = () => "k" + L++, ref = () => "k" + ri(40);
  const BLOCKS = [
    ...Array(8).fill(() => words(5 + ri(30)) + "\n\n"),
    () => "\\section{" + words(2) + "}" + (rnd() < 0.5 ? "\\label{" + lab() + "}" : "") + "\n", () => "\\subsection{" + words(2) + "}\n",
    () => "\\begin{equation}\\label{" + lab() + "}x=" + ri(99) + "\\end{equation}\n\n", () => "See \\ref{" + ref() + "} and \\eqref{" + ref() + "} " + words(5) + ".\n\n",
    () => "In math $y_{\\ref{" + ref() + "}}$ " + words(4) + "\n\n", () => "\\begin{thm}\\label{" + lab() + "}" + words(8) + "\\end{thm}\n\n",
    () => "\\begin{enumerate}\\item " + words(4) + "\\item " + words(3) + "\\end{enumerate}\n\n", () => "A note\\footnote{" + words(3) + "} here.\n\n",
    () => "\\cite{b" + ri(5) + "} says " + words(3) + "\n\n", () => "\\begin{chap}\n\n" + words(9) + "\n\n" + words(4) + "\n\n\\section{In}\n" + words(9) + "\n\n\\end{chap}\n\n",
    () => ch(["\\small ", "\\normalsize ", "\\bfseries ", "\\normalfont ", "\\newpage ", "\\centering "]) + words(3) + "\n\n", () => "\\setcounter{equation}{" + ri(20) + "}\n\n",
    () => "\\begin{figure}\\caption{" + words(3) + "}\\label{" + lab() + "}\\end{figure}\n\n", () => "\\renewcommand{\\zz}{" + ch(["Z", "Y", "\\textit{q}"]) + "}\n\n",
    () => "\\begin{tabular}{cc}a&b\\\\c&d\\end{tabular}\n\n", () => "{\\itshape " + words(6) + "\n\n" + words(3) + "}\n\n",
  ];
  const pre = () => "\\documentclass{" + ch(["article", "article", "amsart", "report"]) + "}\n\\usepackage{amsmath" + (rnd() < 0.3 ? ",cleveref" : "") + "}" + (rnd() < 0.25 ? "\\usepackage{natbib}" : "")
    + "\n\\newtheorem{thm}{Theorem}" + (rnd() < 0.5 ? "[section]" : "") + "\n\\newenvironment{chap}{}{}\\newenvironment{part2}{\\def\\zz{in}}{}\n\\newcommand{\\zz}{Z}\n\\title{T}\\author{A}\n\\begin{document}\n\\maketitle\n" + (rnd() < 0.5 ? "\\tableofcontents\n" : "");
  const how = {}; let edits = 0, wrong = 0;
  for (let d = 0; d < +(process.argv[3] ?? 15); d++) {
    L = 0; const N = 20 + ri(40), a = ri(N), z = a + ri(N - a), b = [];
    for (let i = 0; i < N; i++) { if (i === a) b.push("\\begin{part2}\n\n"); b.push(ch(BLOCKS)()); if (i === z) b.push("\\end{part2}\n\n"); }
    let t = pre() + b.join("") + "\\begin{thebibliography}{9}\\bibitem{b0} X\\bibitem{b1} Y\\bibitem{b2} V\\end{thebibliography}\n\\end{document}\n";
    const e = new Engine({ keepFrom: 0, step: ch([5, 40, 120]) }); e.update(t, { cold: true });
    const e2 = new Engine({ keepFrom: 0, step: 5 }); let other = t; stepped(e2, t, { cold: true });
    for (let k = 0; k < +(process.argv[4] ?? 10); k++) {
      const lo = t.indexOf("\\maketitle") + 10, at = lo + ri(t.length - lo - 40), what = ri(10), gap = (p) => t.indexOf("\n\n", p) + 2; let u;
      if (what < 4) u = t.slice(0, at) + ch(["a", "word ", "b", " ", "\n\n", "1"]) + t.slice(at); else if (what < 6) u = t.slice(0, at) + t.slice(at + 1 + ri(3));
      else if (what < 8) u = t.slice(0, gap(at)) + ch(BLOCKS)() + t.slice(gap(at)); else if (what === 8) { const p = gap(at), q = gap(p); u = q > p ? t.slice(0, p) + t.slice(q) : t; }
      else u = t.slice(0, at) + ch(["\\", "{", "}", "$", "$\\frac{1}$", "\\end{part2}", "%", "\\ref{k3}", "\\label{q}"]) + t.slice(at);
      const x = show(e.update(u, {})), y = whole(u); edits++; how[e.last?.how ?? "whole"] = (how[e.last?.how ?? "whole"] ?? 0) + 1;
      stepped(e2, other, {}, 1 + ri(8)); const z = show(stepped(e2, u, {})); other = t.slice(0, at) + "z" + ch(BLOCKS)() + t.slice(at + ri(9));
      if (x !== y || z !== y) { if (!wrong++) console.log("FAIL random document " + d + ", edit " + k + (x === y ? ", in steps" : "") + "\n  " + differ(x === y ? z : x, y)); break; }
      t = u;
    }
  }
  ok("random edits: " + wrong + " of " + edits + " wrong", !wrong);
  ok("random edits: some of each kind", how.part > edits / 10 && how.on > edits / 10, JSON.stringify(how));
  console.log(edits + " random edits: " + JSON.stringify(how) + ", " + steps + " steps");
}
console.log(bad ? "FAIL: " + bad + " of " + n : "ok: " + n + " checks"); process.exit(bad ? 1 : 0);
