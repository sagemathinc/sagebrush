// ci: web-browser/board-unit.2 order=140 runner=bun
// A document's colours: \colorlet in text, boxes, formulas and figures, the colours it and \definecolor name in formulas,
// xcolor's mixes, and arrow tips with options. The values are xcolor's as pdfLaTeX converts them (\convertcolorspec to
// RGB, TeX Live 2023; a mix in text may round one off).
//   bun web/latex/test-latex-colors.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import * as R from "./engine/render.mjs";

R.setKatex(katex.renderToString, katex.__renderToHTMLTree);
for (const f of ["Figures", "Lengths", "Mathfix"]) R["install" + f](await import("./engine/" + f.toLowerCase() + ".mjs"));
let n = 0, bad = 0;
const ok = (what, cond, more) => { n++; if (!cond) { bad++; console.log("FAIL " + what + "\n  " + String(more).slice(0, 600)); } };
const PRE = "\\documentclass{article}\\usepackage{tikz}\\usetikzlibrary{arrows.meta}\\definecolor{navy}{HTML}{173752}\\definecolor{rust}{HTML}{993D1A}";
const draw = (body, pre = "") => { const r = new Engine({}).update(PRE + pre + "\\begin{document}\n" + body + "\n\\end{document}\n", { cold: true }); return { h: r.chunks.join("").replace(/<annotation.*?<\/annotation>/g, ""), p: r.problems.map((x) => x.name) }; };
const pic = (o, more = "") => "\\begin{tikzpicture}" + more + "\\draw[" + o + "] (0,0)--(1,1);\\end{tikzpicture}";
const strokes = (h) => [...h.matchAll(/stroke="(rgb[^"]*)"/g)].map((m) => m[1].slice(4, -1)).join(" ");

// 1. figures
for (const [what, body, want, pre = ""] of [
  ["a colour by another name", "\\colorlet{ink}{navy}" + pic("ink"), "23,55,82"],
  ["in the preamble", pic("ink,thick"), "23,55,82", "\\colorlet{ink}{navy}"],
  ["as it was then, the other defined anew", "\\colorlet{ink}{navy}\\definecolor{navy}{HTML}{FF0000}" + pic("ink") + pic("navy"), "23,55,82 255,0,0"],
  ["a mix, and a tint of it", "\\colorlet{ink}{navy!40!red}" + pic("ink") + pic("draw=ink!50"), "162,22,33 209,138,144"],
  ["cmyk mixes in their own model", "\\colorlet{k}{cyan!50}\\colorlet{l}{k!50!yellow}" + pic("k") + pic("l") + pic("l!50"), "128,255,255 191,255,128 223,255,191"],
  ["gray in the other's model", "\\colorlet{g}{gray!30}\\colorlet{h}{g!50!cyan}" + pic("g") + pic("h"), "217,217,217 108,236,236"],
  ["one of xcolor's names", "\\colorlet{red}{blue}" + pic("red"), "0,0,255"],
  ["in the picture", pic("q", "\\colorlet{q}{navy}"), "23,55,82"],
]) { const { h, p } = draw(body, pre); ok("figure: " + what, strokes(h).replace("209,139,144", "209,138,144") === want && !p.length, strokes(h) + " " + p); }
for (const [what, def] of [["the current colour", "\\colorlet{ink}{navy}\\colorlet{ink}{.}"], ["an unknown colour", "\\colorlet{ink}{navy}\\colorlet{ink}{nosuch!50}"]]) { const { h, p } = draw(def + pic("ink")); ok("figure: " + what + " is said, the old one not kept", !strokes(h) && p.some((x) => /ink/.test(x)), p); }
{
  // (mixes of mixes: drawn, in no time)
  const N = 400, t0 = performance.now(), { h, p } = draw("\\colorlet{c0}{red}\\colorlet{d0}{blue}" + Array.from({ length: N }, (_, i) => `\\colorlet{c${i + 1}}{c${i}!90!d${i}}\\colorlet{d${i + 1}}{d${i}!90!c${i}}`).join("") + pic("c" + N));
  ok("figure: a long chain of mixes", /^12\d,0,12\d$/.test(strokes(h)) && !p.length && performance.now() - t0 < 5000, strokes(h) + " " + p + " " + (performance.now() - t0));
}

// 2. text and boxes
{ const { h, p } = draw("\\colorlet{ink}{navy}\\textcolor{ink}{T} \\colorbox{ink!20}{B}"); ok("text and a box", /color:#173752">T/.test(h) && /background:rgb\(209,215,220\)">B/.test(h) && !p.length, h); }

// 3. formulas
const L = "\\colorlet{ink}{rust}\\colorlet{y}{navy}";
for (const [what, f, want] of [
  ["\\color", "\\color{ink}x", ["color:#993d1a"]], ["\\textcolor, its text a colour's name", "\\textcolor{ink}{y}", ["color:#993d1a"]], ["\\definecolor's", "\\textcolor{navy}{x}", ["color:#173752"]],
  ["a mix", "\\textcolor{red!50}{z}", ["color:#ff8080"]], ["by its model", "\\textcolor[rgb]{1,0,0}{b}", ["color:#ff0000"]], ["KaTeX's own name", "\\textcolor{red}{ink}", ["color:red"]],
  ["boxes", "\\colorbox{ink}{a}\\fcolorbox{ink}{navy!20}{b}", ["background-color:#993d1a", "background-color:#d1d7dc", "border-color:#993d1a"]], ["nested", "\\textcolor{red}{a\\textcolor{ink}{b}}", ["color:red", "color:#993d1a"]],
]) { const { h, p } = draw(L + "$" + f + "$"); ok("formula: " + what, want.every((w) => h.includes(w)) && !h.includes("#cc0000") && !p.length, h.replace(/<math.*?<\/math>/g, "") + p); }

// 4. an arrow whose tips have options, as an option of its own and in a style
for (const [what, o, more] of [["its own", "-{Latex[length=1.7mm]}"], ["both ends", "{Stealth[length=2mm,width=1mm]}-{Latex[length=2mm]}"], ["in a style", "link", "\\tikzset{link/.style={-{Latex[length=1.7mm]},draw=navy}}"]]) {
  const { h, p } = draw((more ?? "") + pic(o)); ok("tips: " + what, (h.match(/marker-(?:start|end)=/g) ?? []).length === (what === "both ends" ? 2 : 1) && !p.length, p + h.slice(0, 300));
}
console.log(bad ? "FAIL: " + bad + " of " + n : "ok: a document's colours, " + n + " checks"); process.exit(bad ? 1 : 0);
