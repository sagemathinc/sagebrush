// ci: checks.3 order=110 runner=bun
// The package fixtures against TeX's text (web/latex/package-fixtures.mjs): each fixture's preview shows exactly its
// expect.json's share of TeX's tokens, stray tokens and problems. A ratchet held both ways: a change that shows less
// fails, and so does one that shows more until the same PR records the new numbers (so a later change can't quietly
// give the gain back), toward recall 1, no strays and no problems.
//   bun web/latex/test-latex-packages.mjs            (the checks)
//   bun web/latex/test-latex-packages.mjs --report   (each fixture's numbers, its missing and stray tokens, and problems)
import { fixtureNames, measure, expectOf } from "./package-fixtures.mjs";
import { installBoxes } from "./engine/render.mjs";
import { Engine } from "./engine/pipeline.mjs";
import { safePreviewHtml } from "../safe-preview.ts";

installBoxes(await import("./engine/boxes.mjs"));
const report = process.argv.includes("--report");
const results = [];
const check = (name, ok, detail) => { results.push([name, !!ok]); if (!ok) console.log("FAIL", name, JSON.stringify(detail)?.slice(0, 600)); };
const names = fixtureNames();
check("fixtures-found", names.length >= 11, names);
for (const name of names) {
  const m = measure(name), e = expectOf(name);
  const probs = [...new Set(m.problems.map((p) => p.kind + ":" + p.name))];
  if (report) console.log(name, JSON.stringify({ recall: Math.round(m.recall * 1e4) / 1e4, stray: m.strayCount, problems: m.problems.length, missing: m.missing, strayTokens: m.strayTokens, missingTokens: m.missingTokens, problemNames: probs }));
  // (better than recorded fails too: record the gain in expect.json in the same change)
  const way = (got, want, better) => (got === want ? "" : better ? " (better: record it in expect.json)" : " (worse)");
  const r4 = Math.round(m.recall * 1e4) / 1e4;
  check(name + "-recall" + way(r4, e.recall, r4 > e.recall), r4 === e.recall, { recall: r4, want: e.recall, missing: m.missing });
  check(name + "-stray" + way(m.strayCount, e.stray, m.strayCount < e.stray), m.strayCount === e.stray, { stray: m.strayCount, want: e.stray, tokens: m.stray.slice(0, 20) });
  check(name + "-problems" + way(m.problems.length, e.problems, m.problems.length < e.problems), m.problems.length === e.problems, { problems: m.problems.length, want: e.problems, names: probs });
  // (the tokens themselves too: a swap the counts don't show (the body's "Body" lost a letter while a leaked header word
  //  stands in for it) is a change)
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  check(name + "-stray-tokens", same(m.strayTokens, e.strayTokens), { got: m.strayTokens, want: e.strayTokens });
  check(name + "-missing-tokens", same(m.missingTokens, e.missingTokens), { got: m.missingTokens, want: e.missingTokens });
}

// Basic boxes, from article documents typeset with pdfLaTeX (TeX Live 2023). Check the PDF's
// text and geometry in preview units and the mixes in the preview's xcolor palette.
const boxes = (name, pre, body) => {
  const src = "\\documentclass{article}\n" + pre + "\n\\begin{document}\n" + body + "\n\\end{document}";
  const r = new Engine().update(src);
  const html = r.chunks.join("");
  check("box-markup-" + name, safePreviewHtml(html) === html && !html.includes(">>"), html);
  return { html, chunks: r.chunks, problems: r.problems };
};
{
  const f = boxes("framed", String.raw`\usepackage{xcolor,framed}\definecolor{shadecolor}{RGB}{200,215,245}`,
    String.raw`\begin{framed}Frame\end{framed}
\begin{shaded}Shade\end{shaded}
\begin{snugshade}Snug\end{snugshade}
\begin{leftbar}Bar\end{leftbar}`);
  check("framed-package", !f.problems.length && f.chunks.length === 4, f.problems);
  check("framed-rule", /border:0.4pt solid;padding:9pt.*>Frame</.test(f.chunks[0]), f.chunks[0]);
  check("shaded-bleed", /padding:9pt;margin:0.8em -9pt;background:rgb\(200,215,245\).*?>Shade</.test(f.chunks[1]), f.chunks[1]);
  check("snugshade-bleed", /padding:3pt;margin:0.8em -3pt;background:rgb\(200,215,245\).*?>Snug</.test(f.chunks[2]), f.chunks[2]);
  check("leftbar-rule", /border-left:3pt solid;padding-left:10pt.*>Bar</.test(f.chunks[3]), f.chunks[3]);
}
{
  const pre = String.raw`\usepackage{tcolorbox}
\newtcolorbox{answer}[2][Result]{colframe=black!50,title={#1, part #2},sharp corners}
\newtcolorbox{blank}{height=3cm,title=Answer,colback=white}`;
  const t = boxes("tcolorbox", pre, String.raw`\begin{tcolorbox}Defaults\end{tcolorbox}
\begin{tcolorbox}[title={Read, then \emph{solve}},fonttitle=\bfseries,coltitle=red,colframe=orange!70!black,colback=yellow!10,arc=2mm,boxrule=1pt,left=1mm,right=2mm,top=3mm,bottom=4mm,width=.75\linewidth,height=2cm,halign=center]Centered\end{tcolorbox}
\begin{answer}{A}One\end{answer}
\begin{answer}[Proof]{B}Two\end{answer}
\begin{blank}\end{blank}
Before \tcbox{Short} after`);
  const [normal, styled, one, two, empty, before, short, after] = t.chunks;
  check("tcolorbox-package", !t.problems.length && !/colback|fonttitle|#1/.test(t.html), t.problems);
  check("tcolorbox-defaults", /width:100%;border:0.5mm solid rgb\(64,64,64\);border-radius:1.5mm;background:rgb\(242,242,242\).*Defaults/.test(normal), normal);
  check("tcolorbox-colors", /border:1.00pt solid rgb\(179,90,0\).*background:rgb\(255,255,230\).*tcb-title.*background:rgb\(179,90,0\)/.test(styled), styled);
  check("tcolorbox-title", /class="b" style="color:#f00">Read, then <\/span><span class="b it" style="color:#f00">solve<\/span>/.test(styled), styled);
  check("tcolorbox-dimensions", styled?.includes("width:75.00%;height:56.91pt") && styled.includes("border-radius:calc(5.69pt - -1.00pt)"), styled);
  check("tcolorbox-insets-alignment", styled?.includes('padding:calc(8.54pt - -1mm) calc(5.69pt - -1mm) calc(11.38pt - -1mm) calc(2.85pt - -1mm)"><div class="p ni al-c">Centered</div>'), styled);
  check("newtcolorbox-default", /solid rgb\(128,128,128\);border-radius:0;.*color:#fff">Result, part A<.*>One</.test(one), one);
  check("newtcolorbox-explicit", />Proof, part B<.*>Two</.test(two), two);
  check("newtcolorbox-empty", /height:85.36pt;.*background:#fff.*>Answer<.*tcb-body[^>]*><\/div>/.test(empty), empty);
  check("tcbox-natural-width", />Before</.test(before) && /width:fit-content;.*>Short</.test(short) && />after</.test(after), t.chunks.slice(-3));
}
{
  const nine = boxes("nine", String.raw`\usepackage{tcolorbox}
\newtcolorbox{nine}[9]{title={#9, #1}}`, String.raw`\begin{nine}{A}{B}{C}{D}{E}{F}{G}{H}{I}Body\end{nine}`);
  check("newtcolorbox-ninth-parameter", !nine.problems.length && />I, A<.*>Body</.test(nine.html), nine);
}
{
  // pdfLaTeX: title "Problem [5 points]" and "Solve." on yellow: a bracket in a declared value doesn't end the options
  const pts = boxes("points", String.raw`\usepackage{tcolorbox}
\newtcolorbox{problem}[1]{title=Problem [#1 points],colback=yellow}`, String.raw`\begin{problem}{5}Solve.\end{problem}`);
  check("newtcolorbox-bracket-in-value", !pts.problems.length && />Problem \[5 points\]</.test(pts.html) && /background:#ff0/.test(pts.html) && />Solve\.</.test(pts.html) && !/colback/.test(pts.html), pts);
  // pdfLaTeX: a yellow 6 cm box titled "Score [3]"; a bold title. Already-braced values are kept, not wrapped again
  const braced = boxes("braced", String.raw`\usepackage{tcolorbox}
\newtcolorbox{mybox}[1]{title={Score [#1]},colback={yellow},width={6cm}}
\newtcolorbox{examplebox}{title=Example,fonttitle={\bfseries}}`, String.raw`\begin{mybox}{3}Body\end{mybox}
\begin{examplebox}Text\end{examplebox}`);
  check("newtcolorbox-braced-values", /width:170\.7\d*pt|width:6cm/.test(braced.html) && /background:#ff0/.test(braced.html) && />Score \[3\]</.test(braced.html) && /class="b"[^>]*>Example</.test(braced.html), braced.html);
  // pdfLaTeX: "A [B] C" on yellow at 6 cm: groups at both ends that are not one group are still braced
  const ends = boxes("ends", String.raw`\usepackage{tcolorbox}
\newtcolorbox{ends}{title={A} [B] {C},colback={yellow},width={6cm}}`, String.raw`\begin{ends}Body\end{ends}`);
  check("newtcolorbox-braced-ends-not-whole", />A \[B\] C</.test(ends.html) && /background:#ff0/.test(ends.html) && /width:170\.7\d*pt/.test(ends.html) && />Body</.test(ends.html), ends.html);
  // pdfLaTeX: "x = 42" with 42 boxed; the options are not typeset
  // (KaTeX's own markup, so not the box-markup check: the sanitizer only normalizes its inline styles)
  const m = { html: new Engine().update("\\documentclass{article}\n\\usepackage{tcolorbox}\n\\begin{document}\n$x=\\tcbox[on line,colback=yellow]{42}$\n\\end{document}").chunks.join("") };
  // (the box takes 42 and the group after it stays: the chunk always pushes the options group, so the skip is exact)
  const m2 = new Engine().update("\\documentclass{article}\n\\usepackage{tcolorbox}\n\\begin{document}\n$\\tcbox[on line]{42}\\,{y}$\n\\end{document}").chunks.join("");
  check("tcbox-in-math-no-options", /fbox/.test(m2) && /42/.test(m2) && /mathnormal[^>]*>y</.test(m2), m2);
  // pdfLaTeX: "Net" and "Tax" above the boxed 1000 and 250
  const m3 = new Engine().update("\\documentclass{article}\n\\usepackage{tcolorbox}\n\\begin{document}\n$\\tcbox[on line,title=Net]{1000}+\\tcbox[on line,title=Tax]{250}=1250$\n\\end{document}").chunks.join("");
  const t3 = m3.replace(/<[^>]*>/g, "");
  check("tcbox-in-math-title", /Net/.test(t3) && /Tax/.test(t3) && /1000/.test(t3) && /250/.test(t3) && !/online/.test(t3), m3);
  // a title KaTeX can hold (an escaped &) stays; one it can't (a bare &) is dropped, and the formula never becomes an error
  const m4 = new Engine().update("\\documentclass{article}\n\\usepackage{tcolorbox}\n\\begin{document}\n$\\tcbox[title=A \\& B]{1}+\\tcbox[title={C & D}]{2}$\n\\end{document}").chunks.join("");
  const t4 = m4.replace(/<[^>]*>/g, "");
  check("tcbox-in-math-title-guard", !/katex-error/.test(m4) && /A\s*&amp;\s*B/.test(t4) && /2/.test(t4) && !/C/.test(t4), m4);
  check("tcbox-in-math", !/online|colback|yellow/.test(m.html.replace(/<[^>]*>/g, "")) && /42/.test(m.html) && /fbox/.test(m.html), m.html);
}
{
  const b = boxes("options", String.raw`\usepackage{tcolorbox}
\tcbuselibrary{skins,breakable}
\newtcolorbox{task}[1][]{colframe=blue,#1}`, String.raw`\begin{task}[title={Check, me},breakable,enhanced]Body\end{task}
\tcbox[colback=yellow!10,sharp corners]{Tag}`);
  check("box-unsupported-still-drawn", /solid #00f.*>Check, me<.*>Body<.*width:fit-content.*background:rgb\(255,255,230\).*?>Tag</.test(b.html), b.html);
  check("box-unsupported-named", b.problems.map((p) => p.kind + ":" + p.name).join("|") === "unsupported-library:tcbuselibrary{skins,breakable}|unsupported-option:tcolorbox breakable|unsupported-option:tcolorbox enhanced", b.problems);
  // (said only of tcolorbox's own command, once it is loaded: not of a document's, nor of one TeX doesn't know)
  const lib = (pre, body = "Text") => boxes("library", pre, body).problems.map((p) => p.kind + ":" + p.name).join("|");
  check("box-library-macro", lib("\\usepackage{tcolorbox}\\newcommand{\\libs}{most}\\tcbuselibrary{\\libs}") === "unsupported-library:tcbuselibrary{most}");
  check("box-library-not-loaded", lib("\\tcbuselibrary{skins}") === "precommand:tcbuselibrary");
  check("box-library-own", lib("\\newcommand{\\tcbuselibrary}[1]{(#1)}", "A \\tcbuselibrary{skins}") === "");
}

{
  const nested = boxes("nested", String.raw`\usepackage[skins]{tcolorbox}
\usepackage{framed}
\definecolor{shadecolor}{gray}{0.9}
\newtcolorbox{note}[1][A]{title={Note #1},colback=shadecolor,width=\linewidth,halign=flush right,sharp corners=north}`,
    String.raw`\begin{note}[B]Outer\begin{framed}Inner\end{framed}\end{note}
\begin{note}Last\end{note}
\tcbox[title=Badge,colback=white,colframe=red,boxrule=0pt]{Word}`);
  check("box-package-option", nested.problems.length === 1 && nested.problems[0].kind === "unsupported-option" && nested.problems[0].name === "tcolorbox skins", nested.problems);
  check("box-nested", /width:100.00%;.*border-radius:0 0 1.5mm 1.5mm;background:rgb\(230,230,230\).*Note B.*al-r">Outer.*class="framed".*Inner.*Note A.*Last/.test(nested.html), nested.html);
  check("tcbox-title", /width:fit-content;border:0.00pt solid #f00.*Badge.*Word/.test(nested.html), nested.html);
}

// pdfLaTeX, article (TeX Live 2023). A macro can supply the text of a value or body,
// but its expansion cannot introduce option delimiters.
{
  const tc = "\\usepackage{tcolorbox}";
  const body = boxes("macro-body", tc + String.raw`\newcommand{\word}{[hello]}\newcommand{\other}{[title=Hello]}`,
    String.raw`\begin{tcolorbox}\word\end{tcolorbox}\begin{tcolorbox}\other\end{tcolorbox}`);
  check("box-bracket-body", !body.problems.length && !body.html.includes("tcb-title") && />\[hello\]<.*>\[title=Hello\]</.test(body.html), body);
  const own = boxes("own", String.raw`\newcommand{\newtcolorbox}[2]{\newenvironment{#1}{READY}{DONE}}\newtcolorbox{res}{title=Hi}`,
    String.raw`\begin{res}Test\end{res}`);
  check("own-newtcolorbox", !own.problems.length && own.html.includes(">READYTestDONE<"), own);
  const names = "newtcolorbox tcbox tcbuselibrary tcbset tcolorbox framed shaded snugshade leftbar".split(" ");
  for (const loaded of [false, true]) {
    const probe = names.map((n) => "\\ifdefined\\" + n + " Y\\else N\\fi ").join("");
    const r = boxes("defined-" + loaded, loaded ? tc + "\\usepackage{framed}" : "", probe);
    check("box-commands-defined-" + loaded, r.html.includes((loaded ? "Y" : "N").repeat(names.length)), r);
  }
  // Preview policy for name collisions at package load: preserve the document definitions.
  const guarded = boxes("guard", String.raw`\newcommand{\tcbox}[1]{Own#1}\newenvironment{framed}{Start}{End}\usepackage{tcolorbox,framed}`,
    String.raw`\tcbox{A}\begin{framed}B\end{framed}`);
  check("box-provide", !guarded.problems.length && guarded.html.includes(">OwnAStartBEnd<"), guarded);
  const tag = boxes("arg", tc + "\\newcommand{\\word}{YES}", "\\tcbox\\word");
  check("tcbox-one-token", tag.chunks.length === 1 && /width:fit-content.*>YES</.test(tag.html), tag);
  const titles = boxes("commas", tc + String.raw`\newcommand{\foo}{Foo, Bar}\newtcolorbox{res}[1][\foo]{title=#1}`,
    String.raw`\begin{res}Body\end{res}\begin{tcolorbox}[title=\foo]Direct\end{tcolorbox}`);
  check("box-title-commas", !titles.problems.length && /tcb-title.*>Foo, Bar<.*>Body<.*tcb-title.*>Foo, Bar<.*>Direct</.test(titles.html), titles);
  const delimiters = boxes("delimiters", tc + "\\newcommand{\\foo}{A, B]C=D}", "\\begin{tcolorbox}[title=\\foo,colback=red]After\\end{tcolorbox}");
  check("box-title-delimiters", !delimiters.problems.length && /background:#f00.*>A, B\]C=D<.*>After</.test(delimiters.html), delimiters);
  const res = "\\begin{res}One\\end{res}";
  const init = boxes("init", tc + "\\newtcolorbox[no counter]{res}{title=Result}", res);
  const warnings = (r) => r.problems.map((p) => p.kind + ":" + p.name).join("|");
  check("box-init", /tcb-title.*>Result<.*>One</.test(init.html) && warnings(init) === "unsupported-option:tcolorbox no counter", init);
  // The PDF has the same inner width (139.41858pt) as width=6cm. Until sums are supported, warn and use the default.
  const sum = boxes("width", tc, "\\begin{tcolorbox}[width=5cm+1cm]Body\\end{tcolorbox}");
  check("box-width-sum", sum.html.includes("width:100%;") && warnings(sum) === "unsupported-option:tcolorbox width", sum);
  const dup = boxes("duplicate", tc + String.raw`\newtcolorbox{res}{title=A}\newtcolorbox{res}{title=B}`, res);
  check("box-redefined", /tcb-title.*>A<.*>One</.test(dup.html) && warnings(dup) === "redefined:res", dup);
  const defaults = boxes("set", tc + "\\tcbset{title=Always,colback=red}", "\\begin{tcolorbox}Body\\end{tcolorbox}");
  check("box-set", warnings(defaults) === "unsupported-option:tcolorbox title|unsupported-option:tcolorbox colback", defaults);
}

const failed = results.filter(([, ok]) => !ok).map(([n]) => n);
console.log(failed.length ? `FAIL: ${failed.length} of ${results.length}: ${failed.join(", ")}` : `ok: the LaTeX package fixtures, ${results.length} checks`);
process.exit(failed.length ? 1 : 0);
