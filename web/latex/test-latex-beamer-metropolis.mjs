// ci: web-browser/board-unit.2 order=131 runner=bun
// The metropolis theme and \setbeamercolor in the preview's beamer (William's, Dec 9 2026: a talk in metropolis, its
// frame titles a filled bar in the talk's colour, its progress bar and n/N numbering, a title page, a standout frame
// and an appendix), each feature in a small fixture with neutral text, against what TeX Live's beamer and metropolis
// draw (their manuals and their output only).
//   bun web/latex/test-latex-beamer-metropolis.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installBeamer } from "./engine/render.mjs";
import * as beamer from "./engine/beamer.mjs";

setKatex(katex.renderToString, katex.__renderToHTMLTree);
installBeamer(beamer);
let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + " " + JSON.stringify(detail).slice(0, 700)); };
const deck = (pre, body) => new Engine({}).update("\\documentclass[aspectratio=169]{beamer}\n" + pre + "\\begin{document}\n" + body + "\n\\end{document}\n", {});
const html = (r) => r.chunks.join("");
const slides = (h) => h.split(/(?=<section class="slide)/).filter((s) => s.startsWith("<section"));
const M = (o) => "\\usetheme[" + o + "]{metropolis}\n";
const fr = (t, b = "Some words.") => "\\begin{frame}{" + t + "}\n" + b + "\n\\end{frame}\n";

// ---- the frame title: metropolis' filled bar; \setbeamercolor{frametitle} its colours, in any theme
{
  const h = html(deck(M(""), fr("One")));
  check(/<section class="slide th-metro"/.test(h) && /<header class="slide-title">One<\/header>/.test(h), "metropolis: the theme's slide (its bar by the theme's own colours)", h.slice(0, 500));
  const c = html(deck(M("") + "\\definecolor{leaf}{HTML}{336699}\n\\setbeamercolor{frametitle}{bg=leaf,fg=white}\n", fr("One")));
  check(/<header class="slide-title" style="background:#336699;color:[^"]+">One<\/header>/.test(c), "\\setbeamercolor{frametitle}{bg=..,fg=..}: the bar's colours", c.slice(0, 500));
  const d = html(deck("\\setbeamercolor*{frametitle}{fg=red}\n", fr("One")));
  check(/<header class="slide-title" style="color:[^"]+">One/.test(d) && !d.includes("frametitle"), "\\setbeamercolor* in the default theme: the title's colour, nothing printed", d.slice(0, 500));
}

// ---- numbering: fraction n/N, counter n, none; the default counter
{
  const two = fr("A") + fr("B");
  const f = slides(html(deck(M("numbering=fraction"), two)));
  check(f.length === 2 && f[0].includes('<div class="mfoot">1/2</div>') && f[1].includes('<div class="mfoot">2/2</div>'), "numbering=fraction: n/N at the foot", f);
  const c = slides(html(deck(M(""), two)));
  check(c[1]?.includes('<div class="mfoot">2</div>'), "numbering: the default counter, n alone", c[1]);
  check(!html(deck(M("numbering=none"), two)).includes("mfoot"), "numbering=none: no number", "");
}

// ---- the progress bar under the frame title: the share of the frames so far, in the progress bar's colours
{
  const f = slides(html(deck(M("progressbar=frametitle") + "\\setbeamercolor{progress bar}{fg=blue,bg=yellow}\n", fr("A") + fr("B") + fr("C") + fr("D"))));
  const bar = (s) => /<\/header><div class="mprog" style="background:([^"]+)"><div style="width:([\d.]+)%;background:([^"]+)"><\/div><\/div>/.exec(s);
  const b = bar(f[0] ?? ""), b3 = bar(f[2] ?? "");
  check(b && b[2] === "25.00" && b3 && b3[2] === "75.00", "progressbar=frametitle: frame 1 of 4 a quarter, 3 of 4 three quarters", f[0]);
  check(b && b[1] !== b[3] && !/eb811b|d6c6b7/.test(b[0]), "progress bar: \\setbeamercolor{progress bar}'s fg and bg", b && b[0]);
  check(!html(deck(M(""), fr("A"))).includes("mprog"), "no progressbar option: no bar (metropolis' default none)", "");
  check(!slides(html(deck(M("progressbar=frametitle"), "\\begin{frame}\nNo title.\n\\end{frame}\n")))[0].includes("mprog"), "progressbar=frametitle: none on a frame without a title", "");
}

// ---- \maketitle outside a frame: a title slide (title, subtitle, a rule, author, date), not counted under metropolis
{
  const r = deck(M("numbering=fraction") + "\\title{Some title}\n\\subtitle{A subtitle}\n\\author{Some author}\n\\date{Some date}\n", "\\maketitle\n" + fr("A") + fr("B"));
  const f = slides(html(r));
  check(f.length === 3 && /class="slide th-metro titlesl"/.test(f[0]) && /<div class="title">Some title<\/div><div class="subtitle">A subtitle<\/div><div class="mrule" style="background:#eb811b"><\/div><div class="author">/.test(f[0]), "\\maketitle outside a frame: its own slide; the subtitle, then metropolis' rule", f[0]);
  check(!f[0].includes("mfoot") && f[1].includes(">1/2<") && f[2].includes(">2/2<"), "metropolis' title slide: no number, not counted", f.map((s) => s.slice(-200)));
  check(!r.problems.some((p) => p.name === "subtitle"), "\\subtitle known", r.problems);
  const d = slides(html(deck("\\title{Some title}\n", "\\maketitle\n" + fr("A"))));
  check(d.length === 2 && d[0].includes('class="titleblock"'), "the default theme: \\maketitle outside a frame a slide too", d[0]);
}

// ---- standout: dark, its text \Large and bold, centred, no number; counted. \appendix: not numbered nor counted
{
  const f = slides(html(deck(M("progressbar=frametitle,numbering=fraction"), fr("A") + "\\begin{frame}[standout]\nBig words.\\\\\n\\normalsize Small words.\n\\end{frame}\n\\appendix\n" + fr("Extra"))));
  check(f.length === 3 && /class="slide th-metro mstand"/.test(f[1]) && !f[1].includes("mfoot") && !f[1].includes("slide-title"), "[standout]: its own slide, no title bar, no number", f[1]);
  check(/<span class="b sz-Large">Big words\./.test(f[1]) && /<span class="b">Small words\./.test(f[1]), "[standout]: \\Large bold, a \\normalsize in it the slide's size", f[1]);
  check(f[0].includes(">1/2<") && !f[2].includes("mfoot") && !f[2].includes("mprog"), "the standout counted (1/2); after \\appendix no number nor bar, not counted", f.map((s) => s.slice(0, 300)));
}

// ---- \alert: \setbeamercolor{alerted text}'s colour; in small text, as small as it (the size once); metropolis' bullets
{
  const h = html(deck("\\setbeamercolor{alerted text}{fg=blue}\n", fr("A", "\\footnotesize Small \\alert{marked} words.")));
  check(/<span class="alert" style="color:[^"]+">marked<\/span>/.test(h), "\\setbeamercolor{alerted text}: the alert's colour; its text not sized again inside", h.slice(h.indexOf("slide-body"), h.indexOf("slide-body") + 300));
  const d = html(deck("", fr("A", "\\footnotesize Small \\alert{marked} words.")));
  check(/<span class="sz-foot">Small <span class="alert">marked<\/span> words\.<\/span>/.test(d), "\\alert in \\footnotesize: one size, not .8 of .8", d.slice(d.indexOf("slide-body"), d.indexOf("slide-body") + 300));
  const l = html(deck(M(""), fr("A", "\\begin{itemize}\\item one \\begin{itemize}\\item two\\end{itemize}\\end{itemize}")));
  check((l.match(/<span class="lbl">•<\/span>/g) ?? []).length === 2, "metropolis: a round bullet at each level", l.slice(l.indexOf("slide-body"), l.indexOf("slide-body") + 400));
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: beamer's metropolis theme and colours, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
