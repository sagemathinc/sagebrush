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
  check("tcolorbox-colors", /border:1.00pt solid rgb\(179,95,0\).*background:rgb\(250,250,230\).*tcb-title.*background:rgb\(179,95,0\)/.test(styled), styled);
  check("tcolorbox-title", /class="b" style="color:#d00">Read, then <\/span><span class="b it" style="color:#d00">solve<\/span>/.test(styled), styled);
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
  const b = boxes("options", String.raw`\usepackage{tcolorbox}
\tcbuselibrary{skins,breakable}
\newtcolorbox{task}[1][]{colframe=blue,#1}`, String.raw`\begin{task}[title={Check, me},breakable,enhanced]Body\end{task}
\tcbox[colback=yellow!10,sharp corners]{Tag}`);
  check("box-unsupported-still-drawn", /solid #00c.*>Check, me<.*>Body<.*width:fit-content.*background:rgb\(250,250,230\).*?>Tag</.test(b.html), b.html);
  check("box-unsupported-named", b.problems.map((p) => p.kind + ":" + p.name).join("|") === "unsupported-library:tcbuselibrary{skins,breakable}|unsupported-option:tcolorbox breakable|unsupported-option:tcolorbox enhanced", b.problems);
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
  check("tcbox-title", /width:fit-content;border:0.00pt solid #d00.*Badge.*Word/.test(nested.html), nested.html);
}

const failed = results.filter(([, ok]) => !ok).map(([n]) => n);
console.log(failed.length ? `FAIL: ${failed.length} of ${results.length}: ${failed.join(", ")}` : `ok: the LaTeX package fixtures, ${results.length} checks`);
process.exit(failed.length ? 1 : 0);
