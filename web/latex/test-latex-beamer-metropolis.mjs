// ci: web-browser/board-unit.2 order=131 runner=bun
// The metropolis theme and \setbeamercolor in the preview's beamer (William's, Dec 9 2026: a talk in metropolis, its
// frame titles a filled bar in the talk's colour, its progress bar and n/N numbering, a title page, a standout frame
// and an appendix), each feature in a small fixture with neutral text, against what TeX Live's beamer and metropolis
// draw (their manuals and their output only).
//   bun web/latex/test-latex-beamer-metropolis.mjs
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installTables, installLengths, installBeamer } from "./engine/render.mjs";
installTables(await import("./engine/tables.mjs"));
installLengths(await import("./engine/lengths.mjs"));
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
  check(/<header class="slide-title" style="(background:transparent;)?color:[^"]+">One/.test(d) && !d.includes("frametitle"), "\\setbeamercolor* in the default theme: the title's colour, nothing printed", d.slice(0, 500));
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

// ---- standout: dark, its text \Large and bold, centred, no number, not counted. \appendix: counted, not numbered
{
  const f = slides(html(deck(M("progressbar=frametitle,numbering=fraction"), fr("A") + "\\begin{frame}[standout]\nBig words.\n\\end{frame}\n\\appendix\n" + fr("Extra"))));
  check(f.length === 3 && /class="slide th-metro mstand"/.test(f[1]) && !f[1].includes("mfoot") && !f[1].includes("slide-title"), "[standout]: its own slide, no title bar, no number", f[1]);
  check(/<span class="b sz-Large">Big words\.<\/span>/.test(f[1]), "[standout]: its text \\Large and bold", f[1]);
  check(f[0].includes(">1/2<") && !f[2].includes("mfoot") && !f[2].includes("mprog"), "the standout not counted, the appendix frame counted (1/2); after \\appendix no number nor bar", f.map((s) => s.slice(0, 300)));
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

// ---- the review's cases (round 1)
{
  const sl = (pre, body) => slides(html(deck(pre, body)));
  // (1) a colour named __proto__ is a name only, and one preview's colours are not the next one's
  sl("\\setbeamercolor{__proto__}{fg=red}\n", fr("A"));
  const iso = sl(M("") + "\\setbeamercolor{frametitle}{bg=yellow}\n", fr("A"))[0];
  check(!/color:/.test(/<header[^>]*>/.exec(iso)?.[0] ?? "") && ({}).fg === undefined, "a colour named __proto__: no leak into the next preview or Object.prototype", iso.slice(0, 300));
  // (2) standout: not counted, its head bar the frames so far, its title kept
  const so = sl(M("progressbar=head,numbering=fraction"), fr("A") + "\\begin{frame}[standout]{Loud}\nWords.\n\\end{frame}\n" + fr("B"));
  check(so[0].includes(">1/2<") && !so[1].includes("mfoot") && /width:50\.00%/.test(so[1]) && /<header class="slide-title">Loud/.test(so[1]) && so[2].includes(">2/2<"), "standout: 1/2, (bar at half, title kept), 2/2", so.map((x) => x.slice(0, 200)));
  // (3) an appendix frame counts in the total
  const ap = sl(M("progressbar=frametitle,numbering=fraction"), fr("A") + "\\appendix\n" + fr("Z"));
  check(ap[0].includes(">1/2<") && /width:50\.00%/.test(ap[0]) && !ap[1].includes("mfoot") && !ap[1].includes("mprog"), "appendix: main frame 1/2 at half; the appendix frame no number nor bar", ap.map((x) => x.slice(-260)));
  // (4) [label=standout] is no standout frame
  const lb = sl(M(""), "\\begin{frame}[label=standout]{Ordinary}\nWords.\n\\end{frame}\n");
  check(!lb[0].includes("mstand") && /<header class="slide-title">Ordinary/.test(lb[0]) && lb[0].includes('class="mfoot"'), "[label=standout]: an ordinary frame", lb[0].slice(0, 300));
  // (5) an option given twice: its last value
  const tw = sl(M("progressbar=head,progressbar=foot,numbering=none,numbering=fraction"), fr("A"));
  check(/mfoot">1\/1<\/div><div class="mprog"/.test(tw[0]) && !/<\/header><div class="mprog"/.test(tw[0]), "progressbar and numbering given twice: the last values (foot, fraction)", tw[0].slice(-300));
  // (6) an empty title: no bar, no progress; [plain] with a title: both
  const e6 = sl(M("progressbar=frametitle"), "\\begin{frame}{}\nX\n\\end{frame}\n\\begin{frame}[plain]{Plain title}\nY\n\\end{frame}\n");
  check(!e6[0].includes("slide-title") && !e6[0].includes("mprog") && /slide-title">Plain title<\/header><div class="mprog"/.test(e6[1]), "{}: no title bar nor progress; [plain]{title}: both", e6.map((x) => x.slice(0, 260)));
  // (7) \setbeamercolor* starts afresh, and an empty key removes it
  for (const reset of ["\\setbeamercolor*{frametitle}{fg=blue}", "\\setbeamercolor{frametitle}{bg=}"]) {
    const r7 = sl(M("") + "\\setbeamercolor{frametitle}{bg=yellow}\n" + reset + "\n", fr("A"))[0];
    check(/<header[^>]*background:transparent/.test(r7) && !/<header[^>]*#ff0/.test(r7), "a colour reset (" + reset + "): no fill, neither the yellow nor the theme's", /<header[^>]*>/.exec(r7)?.[0]);
  }
  // (option and colour values in braces)
  const br = sl("\\usetheme[progressbar={foot},numbering={fraction}]{metropolis}\\setbeamercolor{frametitle}{bg={yellow},fg={ blue }}\n", fr("A") + fr("B"));
  check(/1\s*\/\s*2/.test(br[0].replace(/<[^>]*>/g, "")) && /mprog/.test(br[0]) && /slide-title" style="background:#ff0;color:#00f/.test(br[0]), "values in braces: a fraction, a bar in the footer, blue on yellow", br[0].slice(0, 700));
  // (8) xcolor mixes: red!50 half red and white; blue!50!red between them
  const m8 = sl(M("progressbar=frametitle") + "\\setbeamercolor{frametitle}{bg=red!50}\n\\setbeamercolor{progress bar}{fg=blue!50!red}\n", fr("A"))[0];
  check(/<header class="slide-title" style="background:rgb\(255,128,128\)/.test(m8) && /background:rgb\(128,0,128\)"><\/div>/.test(m8), "red!50 and blue!50!red mixed as xcolor mixes", m8.slice(0, 500));
  // (9) a colour set in a frame or a group is its own
  const s9 = sl(M("progressbar=frametitle") + "\\setbeamercolor{progress bar}{fg=blue}\n", fr("A") + fr("B", "\\setbeamercolor{progress bar}{fg=red}X") + fr("C"));
  const bar = (x) => (/width:[\d.]+%;background:([^"]+)"/.exec(x) ?? [])[1];
  const g9 = html(deck("", fr("A", "Lead {\\setbeamercolor{alerted text}{fg=red}\\alert{one}} \\alert{two}")));
  check(bar(s9[0]) === "#00f" && bar(s9[1]) === "#f00" && bar(s9[2]) === "#00f" && /class="alert" style="color:#f00">one<\/span> <span class="alert">two/.test(g9), "a frame's or a group's colour: its own only", [s9.map(bar), g9.slice(g9.indexOf("slide-body"), g9.indexOf("slide-body") + 200)]);
  const r9 = html(deck(M("") + "\\title{T}\n", "\\maketitle\n\\setbeamercolor{progress bar}{fg=blue}\n" + fr("A")));
  check(/class="mrule" style="background:#eb811b"/.test(r9), "a colour set after \\maketitle: the rule keeps the colour it had", /class="mrule"[^>]*>/.exec(r9)?.[0]);
  // (10) standout: palette primary (normal text's fg the background), not the canvas
  const s10 = sl(M("") + "\\setbeamercolor{normal text}{fg=blue}\n\\setbeamercolor{background canvas}{bg=yellow}\n", "\\begin{frame}[standout]\nW\n\\end{frame}\n")[0];
  check(/mstand" [^>]*style="[^"]*;background:#00f"/.test(s10), "standout: normal text's fg as its background", s10.slice(0, 260));
  // (12) a footline the document sets: no number, no foot bar
  const f12 = sl(M("progressbar=foot,numbering=fraction") + "\\setbeamertemplate{footline}{}\n", fr("A"))[0];
  check(!f12.includes("mfoot") && !f12.includes("mprog"), "\\setbeamertemplate{footline}{}: no number nor bar", f12.slice(-200));
  // (13) a subtitle alone: shown
  const t13 = html(deck(M("") + "\\subtitle{Subtitle only}\\date{}\n", "\\maketitle\n"));
  check(/<div class="subtitle">Subtitle only<\/div>/.test(t13), "\\subtitle alone: the title slide shows it", t13.slice(t13.indexOf("titlesl"), t13.indexOf("titlesl") + 300));
  // (14) a SageTeX item in a \subtitle declared before \title: shown, so not held back as hidden
  const r14 = deck("\\usepackage{sagetex}\n\\subtitle{Value: \\protect\\sage{2+2}}\n\\title{T}\n", "\\maketitle\n");
  check(r14.sageItems.length === 1 && r14.sageItems[0].err !== "hidden", "\\sage in a \\subtitle before \\title: shown, not hidden", r14.sageItems);
  // (15) the sidebar theme: the title slide beside its sidebar
  const t15 = html(deck("\\usetheme{Berkeley}\n\\title{A long title}\n", "\\maketitle\n" + fr("A")));
  check(/class="slide titlesl sbar"/.test(t15), "Berkeley: the title slide makes room for the sidebar", t15.slice(t15.indexOf("<section"), t15.indexOf("<section") + 120));
}

// ---- the review's cases (round 2)
{
  const sl = (pre, body) => slides(html(deck(pre, body)));
  // (1) key=true options; (6) a label whose braced value holds "standout"
  const n1 = sl("\\usetheme{Madrid}\n\\setbeamertemplate{footline}[frame number]\n", fr("A") + "\\begin{frame}[noframenumbering=true]{B}\nX\n\\end{frame}\n" + fr("C"));
  check(n1[0].includes(">1/2<") && n1[1].includes(">1/2<") && n1[2].includes(">2/2<"), "[noframenumbering=true]: 1/2, 1/2, 2/2", n1.map((x) => x.slice(-120)));
  const p1 = sl("\\usetheme{Madrid}\n\\setbeamertemplate{footline}[frame number]\n", fr("A") + "\\begin{frame}[plain=true]{B}\nX\n\\end{frame}\n" + fr("C"));
  check(!p1[1].includes("fno"), "[plain=true]: no footer", p1[1].slice(-160));
  const l6 = sl(M("numbering=fraction"), fr("A") + "\\begin{frame}[label={foo,standout,bar}]{B}\nX\n\\end{frame}\n" + fr("C"));
  check(!l6[1].includes("mstand") && l6[1].includes(">2/3<") && l6[2].includes(">3/3<"), "[label={foo,standout,bar}]: an ordinary frame, 2/3", l6.map((x) => x.slice(-100)));
  // (2) metropolis with \setbeamertemplate{footline}[frame number]: beamer's n/N, no bar
  const f2 = sl(M("progressbar=foot,numbering=fraction") + "\\setbeamertemplate{footline}[frame number]\n", fr("A") + fr("B"));
  check(f2[0].includes('<div class="fno">1/2</div>') && f2[1].includes('<div class="fno">2/2</div>') && !f2[0].includes("mprog"), "metropolis + footline[frame number]: 1/2, 2/2, no bar", f2.map((x) => x.slice(-140)));
  // (3) a footline set in a group around one frame: that frame's only
  const g3 = sl(M("progressbar=foot,numbering=fraction"), fr("A") + "{\\setbeamertemplate{footline}{}\n" + fr("B") + "}\n" + fr("C"));
  check(g3[0].includes(">1/3<") && !g3[1].includes("mfoot") && g3[2].includes(">3/3<") && /width:100\.00%/.test(g3[2]), "a grouped footline: the middle frame's only", g3.map((x) => x.slice(-160)));
  // (5) the rule of each title page in the colour at it, \titlepage too
  const t5 = html(deck(M("") + "\\title{T}\n\\setbeamercolor{progress bar}{fg=blue}\n", "\\begin{frame}\\titlepage\\end{frame}\n\\setbeamercolor{progress bar}{fg=red}\n\\maketitle\n"));
  const rules = [...t5.matchAll(/class="mrule" style="background:([^"]+)"/g)].map((m) => m[1]);
  check(rules.join() === "#00f,#f00", "title rules: blue at \\titlepage, red at the later \\maketitle", rules);
  // (7) \begingroup ... \endgroup: a colour set inside ends there
  const a7 = html(deck("\\setbeamercolor{alerted text}{fg=blue}\n", fr("A", "Lead \\begingroup\\setbeamercolor{alerted text}{fg=red}\\alert{A}\\endgroup\\alert{B}")));
  check(/style="color:#f00">A<\/span>/.test(a7) && /style="color:#00f">B<\/span>/.test(a7), "\\begingroup ... \\endgroup: red A, blue B", a7.slice(a7.indexOf("slide-body"), a7.indexOf("slide-body") + 260));
}
// ---- colours through the boxes the merge with #9144 changed: \alert's text takes the alert's colour, not the text's
//      around it; an overlay span keeps the text's
{
  const h = html(deck(M(""), fr("Colours", "Lead.\n\n{\\color{blue} A \\alert{BBB} C} {\\color{red} D \\uncover<2>{EEE} F} {\\color{red} \\alert{\\only<1->{III}}}")));
  check(/<span class="alert">BBB<\/span>/.test(h), "\\alert inside \\color{blue}: its text in the alert's colour, no blue span inside it", h.slice(h.indexOf("Lead."), h.indexOf("Lead.") + 500));
  check(/<span style="color:#f00">D <span class="ov" data-ov="2" data-ovm="uncover">(?:<span style="color:#f00">)?EEE/.test(h), "\\uncover inside \\color{red}: inside the red span (its text red)", h.slice(h.indexOf("D "), h.indexOf("D ") + 200));
  const g = html(deck(M("") + "\\setbeamercolor{alerted text}{fg=green}\n", fr("Colours", "Lead.\n\n{\\color{blue} A \\alert{GGG} C}")));
  check(/<span class="alert" style="color:[^"]+">GGG<\/span>/.test(g), "\\setbeamercolor{alerted text}: \\alert inside \\color{blue} in the alerted colour, no blue span inside", g.slice(g.indexOf("Lead."), g.indexOf("Lead.") + 300));
  check(/<span class="alert"><span class="ov" data-ov="1-" data-ovm="only">III<\/span><\/span>/.test(h), "\\alert{\\only{..}} in red text: the alert's colour, the overlay adding none", h.slice(h.indexOf("III") - 160, h.indexOf("III") + 40));
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: beamer's metropolis theme and colours, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
