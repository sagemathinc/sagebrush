// ci: checks.3 order=151 runner=bun
// The LaTeX preview's last pass before the page (safe-preview.ts safePreviewHtml, at editor.ts's and build.ts's innerHTML):
//   - the renderer's own output loses nothing: every example, the LaTeX articles, every picture of the TikZ benchmark
//     (bench/latex/tikz) and a document of most of what the preview draws, with KaTeX's HTML and MathML, go through
//     it with not one tag, attribute or style declaration dropped, and a second pass changes nothing;
//   - a .tex that tries to make markup that runs (\href, \url, verbatim, \verb, macros, section titles, TikZ node text,
//     \includegraphics names, colours) comes out inert, through the renderer and this pass as the page does it;
//   - markup that a mistake in the renderer could make is inert after it: <script>, on*= handlers, javascript: and
//     data: addresses, frames, <style>, <foreignObject>, <maction>, <annotation-xml>, a stray </svg>, a fixed
//     position, an id a page script could read as a global;
//   - both places that put the preview into the page use it.
//   bun web/latex/test-latex-sanitize.mjs
import katex from "katex";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Engine } from "./engine/pipeline.mjs";
import { installBoxes, setKatex, installTables, installLengths, installBeamer, installFigures, installFrontmatter } from "./engine/render.mjs";
installTables(await import("./engine/tables.mjs"));
installLengths(await import("./engine/lengths.mjs"));
import { splitChunk } from "./split.ts";
import { safePreviewHtml, CACHE_LIMITS, cacheSizes } from "../safe-preview.ts";

installBoxes(await import("./engine/boxes.mjs"));
setKatex(katex.renderToString, katex.__renderToHTMLTree);
installBeamer(await import("./engine/beamer.mjs"));
installFigures(await import("./engine/figures.mjs"));
installFrontmatter(await import("./engine/frontmatter.mjs"));
const root = new URL("../../", import.meta.url).pathname;
let failures = 0, checks = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { failures++; console.log("FAIL", name, JSON.stringify(detail)?.slice(0, 900)); } };
const BLOB = "blob:http://127.0.0.1:8765/0b6c1f2e-1111-2222-3333-444455556666";
// (the page's way: the render's chunks split into pieces, each put in through this pass)
const pieces = (text) => new Engine({ images: { "pic.png": BLOB, pic: BLOB, "x\" onerror=\"alert(1)": BLOB } }).update(text, { cold: true }).chunks.flatMap((c) => splitChunk(c));

// ---- the renderer's own output: nothing dropped, and the pass is stable
const STRESS = String.raw`\documentclass{article}
\usepackage{amsmath,amssymb,amsthm,hyperref,graphicx,xcolor,cancel,tikz,multicol}
\newtheorem{theorem}{Theorem}
\begin{document}
\title{Stress}\author{A. Person}\date{today}\maketitle
\tableofcontents
\section{Math}\label{s:m}
$\sqrt{x^2+1}$, $\sqrt[3]{y}$, $\overrightarrow{AB}$, $\xrightarrow[below]{above}$, $\overbrace{a+b}^{n}$, $\underbrace{c+d}_{m}$,
$\widehat{xyz}$, $\widetilde{abc}$, $\cancel{x}$, $\bcancel{y}$, $\xcancel{z}$, $\boxed{E=mc^2}$, $\color{red} r$, $\textcolor{blue}{b}$,
$\colorbox{yellow}{c}$, $\fcolorbox{red}{green}{d}$, $\not\equiv$, $\phantom{x}$, $\hphantom{y}$, $\left( \frac{a}{b} \right)$, $\Big\{ x \Big\}$,
$\begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix}$, $\begin{cases} 1 & x>0 \\ 0 & \text{else} \end{cases}$, $\overset{!}{=}$, $\stackrel{a}{b}$,
$\mathbb{R}\mathcal{C}\mathfrak{g}\mathscr{L}$, $\binom{n}{k}$, $\int_0^1 \oint \iint$, $\sum_{k=1}^n$, $\lim_{x\to 0}$, $\vec v \dot x \ddot y$, $\overline{z}\underline{w}$,
$\operatorname{rank} A$, $a \bmod b$, $\pmod{p}$, $\mathrm{d}x$, $\hbox{box}$, $\rule{1em}{2pt}$, $\kern1em\mkern3mu$.
\begin{align} a &= b \label{e:a} \\ c &= d \nonumber \end{align}
\begin{equation*} \begin{bmatrix} a & b \end{bmatrix} \end{equation*}
\begin{gather} x \\ y \end{gather}
\section{Text}
\textbf{bold} \textit{it} \emph{em} \underline{u} \texttt{tt} \textsc{sc} \textcolor{red}{red} \colorbox{yellow}{yb} \fbox{framed}
\href{https://example.com}{a link} \url{https://example.com/x?y=1} \footnote{a note} \ref{s:m} \eqref{e:a} \cite{k}
\begin{verbatim}
a verbatim & block
\end{verbatim}
\begin{itemize}\item one \item[$\star$] two\end{itemize}
\begin{enumerate}\item a\item b\end{enumerate}
\begin{description}\item[Term] def\end{description}
\begin{theorem}[Name] A theorem. \end{theorem}
\begin{proof} A proof. \end{proof}
\begin{center} centered \end{center}\begin{flushright} right \end{flushright}
\begin{multicols}{2} One. \par Two. \end{multicols}\begin{multicols*}{3} A. \par B. \par C. \end{multicols*}
$\Huge x\ \small y\ \Large z$
\begin{minipage}{0.4\textwidth} mini \end{minipage}
\begin{tabular}{|l|c|r|}\hline a & b & c \\ \hline \multicolumn{2}{c}{m} & x \\ \hline\end{tabular}
\begin{figure}[h]\centering\includegraphics[width=3cm]{pic.png}\caption{A figure}\end{figure}
\begin{tikzpicture}\draw[->,thick,red] (0,0) -- (1,1) node[above] {$x^2$}; \fill[blue!20] (2,0) circle (0.5); \node[draw,circle] at (3,0) {N};\end{tikzpicture}
\newpage
\begin{thebibliography}{9}\bibitem{k} K. Author, \emph{Title}.\end{thebibliography}
\end{document}
`;
{
  const docs = [["stress", STRESS]];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".tex")) docs.push([p.slice(root.length), readFileSync(p, "utf8")]); } };
  walk(root + "examples/latex"); walk(root + "articles/latex");
  const bench = JSON.parse(readFileSync(root + "bench/latex/tikz/pictures.json", "utf8")).pictures;
  for (const p of bench) docs.push(["bench " + p.id, "\\documentclass{article}\n\\usepackage{tikz}\n\\begin{document}\n\\begin{tikzpicture}" + (p.opts ? "[" + p.opts + "]" : "") + "\n" + p.src + "\n\\end{tikzpicture}\n\\end{document}\n"]);
  const drops = [], unstable = [];
  let n = 0, svgs = 0, maths = 0;
  for (const [name, text] of docs) for (const h of pieces(text)) {
    n++; if (/<svg/.test(h)) svgs++; if (/<math/.test(h)) maths++;
    const once = safePreviewHtml(h, (w) => drops.push(name + ": " + w));
    if (safePreviewHtml(once) !== once) unstable.push(name);
  }
  // (multicols' column-count and MathML's mathsize among them: \Huge in math, Codex's R0 r2 #1 and #2)
  const st = pieces(STRESS).join("");
  check("preview-sanitize-keeps-columns-and-math-sizes", /style="column-count:2"/.test(safePreviewHtml(st)) && /style="column-count:3"/.test(safePreviewHtml(st)) && /mathsize="2\.488em"/.test(safePreviewHtml(st)), null);
  // (a width of a share and a fixed part, a sum: kept as the renderer writes it, nothing else in a calc())
  const mixed = pieces("\\documentclass{article}\n\\newlength{\\tw}\n\\begin{document}\n\\setlength{\\tw}{\\dimexpr\\linewidth-10pt\\relax}\\begin{minipage}{\\tw}\\rule{\\tw}{1pt}\\end{minipage}\\rule{\\dimexpr.5\\linewidth-2em+3pt\\relax}{1pt}\n\\end{document}\n").join(""), lost = [];
  const kept = safePreviewHtml(mixed, (w) => lost.push(w));
  check("preview-sanitize-keeps-mixed-widths", !lost.length && /class="minipage va-c" style="width:calc\(100\.00% \+ -10\.00pt\)"/.test(kept) && /style="width:calc\(50\.00% \+ 3\.00pt \+ -2\.000em\)/.test(kept), [kept, lost]);
  check("preview-sanitize-other-calcs-dropped", ["calc(var(--x) + 1pt)", "calc(1pt + url(x))", "calc(1pt * 2)", "calc((1pt + 1pt) + 1pt)", "calc(1pt + 1pt", "calc(1pt + 1pt) url(x)"].every((v) => safePreviewHtml('<span style="width:' + v + '">a</span>') === "<span>a</span>"), null);
  check("preview-sanitize-keeps-the-renderers-output", drops.length === 0 && bench.length >= 50 && n > 150 && svgs > 50 && maths > 20, { drops: drops.slice(0, 20), n, svgs, maths, bench: bench.length });
  check("preview-sanitize-stable", unstable.length === 0, unstable.slice(0, 10));
}

// ---- what runs: none of it, in anything the pass puts out
// (checked in what a page would parse as markup: every tag of the output and its attributes; text is only text)
const ACTIVE_TAG = /^(script|iframe|object|embed|style|base|form|input|meta|link|foreignobject|maction|annotation-xml|mglyph|use|animate|set|image|template|textarea|noscript|title|frame|frameset)$/i;
const URL_OK = /^(#|https?:|mailto:|blob:http|data:image\/(?:png|jpeg|gif|webp|svg\+xml);base64,)/i;
const whyActive = (html) => {
  for (const m of html.matchAll(/<\/?([a-zA-Z][\w:-]*)([^>]*)>/g)) {
    if (ACTIVE_TAG.test(m[1])) return "tag " + m[0];
    for (const a of m[2].matchAll(/([^\s"'=\/]+)(?:="([^"]*)")?/g)) {
      const [, an, av = ""] = a, v = av.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
      if (/^on/i.test(an)) return "handler " + m[0];
      if (/^(href|src|xlink:href|action|formaction|data)$/i.test(an) && !URL_OK.test(v)) return "address " + m[0];
      if (/javascript:|vbscript:|data:text|expression\(|url\(\s*['"]?(?!#)/i.test(v)) return "value " + m[0];
      if (an === "style" && /position\s*:\s*fixed/i.test(v)) return "fixed " + m[0];
      if (an === "id" && !/^([a-z][a-z0-9]*-[\w-]+|[a-z]{1,3}\d*)$/.test(v)) return "id " + m[0];
    }
  }
  // (and no < the page would read as a tag's start outside them)
  const rest = html.replace(/<\/?[a-zA-Z][\w:-]*[^>]*>/g, "");
  return /<[a-zA-Z!\/?]/.test(rest) ? "raw < " + rest.slice(rest.search(/<[a-zA-Z!\/?]/), rest.search(/<[a-zA-Z!\/?]/) + 60) : null;
};
const inert = (html) => whyActive(html) === null;

// ---- a .tex that tries to make markup that runs: through the renderer and the pass, inert
{
  const box = pieces(String.raw`\documentclass{article}\usepackage{tcolorbox}\begin{document}\tcbox{Safe}\end{document}`).join("");
  check("preview-sanitize-box-sizing", box.includes("box-sizing:border-box") && safePreviewHtml(box) === box, box);
  const TRIES = [
    String.raw`\href{javascript:alert(1)}{click}`, String.raw`\href{JaVaScRiPt:alert(1)}{click}`, String.raw`\href{ javascript:alert(1)}{x}`,
    String.raw`\href{java	script:alert(1)}{x}`, String.raw`\href{vbscript:msgbox(1)}{x}`, String.raw`\href{data:text/html,<script>alert(1)</script>}{x}`,
    String.raw`\url{javascript:alert(1)}`, String.raw`\url{data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==}`,
    String.raw`\href{https://x" onmouseover="alert(1)}{x}`, String.raw`\href{#" onclick="alert(1)}{x}`,
    "\\begin{verbatim}\n<script>alert(1)</script><img src=x onerror=alert(1)>\n\\end{verbatim}", String.raw`\verb|<script>alert(1)</script>|`,
    String.raw`\newcommand{\x}{<script>alert(1)</script>}\x`, String.raw`\def\y{<img src=x onerror=alert(1)>}\y`,
    String.raw`\section{<svg onload=alert(1)>}`, String.raw`\textbf{<iframe src=javascript:alert(1)>}`, String.raw`\footnote{<style>*{}</style>}`,
    String.raw`\begin{tikzpicture}\node {<script>alert(1)</script>}; \node at (1,0) {$<img src=x onerror=alert(1)>$};\end{tikzpicture}`,
    String.raw`\begin{tikzpicture}\draw[red" onload="alert(1)] (0,0) -- (1,1);\end{tikzpicture}`,
    String.raw`\includegraphics{x" onerror="alert(1)}`, String.raw`\includegraphics{javascript:alert(1)}`,
    String.raw`\begin{tcolorbox}[colframe={red;background:url(x)},width={2cm;position:fixed},title={<script>alert(1)</script>}]
    \tcbox[halign={left;color:red},arc={4pt" onclick="x}]{safe}\end{tcolorbox}`,
    String.raw`\textcolor{red" onclick="alert(1)}{t}`, String.raw`\colorbox{red;background:url(javascript:alert(1))}{t}`,
    String.raw`$\href{javascript:alert(1)}{x}$`, String.raw`$\htmlClass{x" onclick="alert(1)}{y}$`, String.raw`$\url{javascript:alert(1)}$`,
    String.raw`\label{a" onclick="alert(1)}\ref{a" onclick="alert(1)}`, String.raw`\cite{k" onclick="alert(1)}`,
    String.raw`\begin{itemize}\item[<script>alert(1)</script>] x\end{itemize}`, String.raw`\title{</title><script>alert(1)</script>}\maketitle`,
  ];
  const bad = [];
  for (const t of TRIES) {
    const text = "\\documentclass{article}\n\\usepackage{hyperref,graphicx,xcolor,tikz}\n\\begin{document}\n" + t + "\n\\end{document}\n";
    const out = pieces(text).map((h) => safePreviewHtml(h)).join("");
    if (!inert(out)) bad.push([t, whyActive(out)]);
  }
  check("preview-sanitize-tex-inert", bad.length === 0, bad);
}

// ---- markup a mistake in the renderer could make: inert after the pass, and what is kept is kept as it was
{
  const S = safePreviewHtml;
  const HOSTILE = [
    "<script>alert(1)</script>", "<SCRIPT>alert(1)</SCRIPT>", "<img src=x onerror=alert(1)>", "<img src=\"javascript:alert(1)\">",
    "<a href=\"javascript:alert(1)\">x</a>", "<a href=\"&#106;avascript:alert(1)\">x</a>", "<a href=\"java&#x09;script:alert(1)\">x</a>",
    "<a href=\"data:text/html,<script>alert(1)</script>\">x</a>", "<div onclick=\"alert(1)\">x</div>", "<span ONMOUSEOVER=alert(1)>x</span>",
    "<iframe src=\"https://evil.example\"></iframe>", "<object data=x></object>", "<embed src=x>", "<style>body{display:none}</style>",
    "<svg onload=alert(1)><path d=\"M0 0\"/></svg>", "<svg><script>alert(1)</script></svg>", "<svg><foreignObject><img src=x onerror=alert(1)></foreignObject></svg>",
    "<svg><a href=\"javascript:alert(1)\"><text>x</text></a></svg>", "<svg><use href=\"https://evil.example/x.svg#a\"/></svg>",
    "<svg><animate attributeName=\"href\" to=\"javascript:alert(1)\"/></svg>", "<svg><set attributeName=\"onclick\" to=\"alert(1)\"/></svg>",
    "<svg><path style=\"fill:url(https://evil.example/x)\" d=\"M0 0\"/></svg>", "<svg><image href=\"https://evil.example/x.png\"/></svg>",
    "<math><maction actiontype=\"statusline\"><mtext>x</mtext><mtext>y</mtext></maction></math>",
    "<math><annotation-xml encoding=\"text/html\"><img src=x onerror=alert(1)></annotation-xml></math>",
    "<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>", "<math href=\"javascript:alert(1)\"><mi>x</mi></math>",
    "</svg><img src=x onerror=alert(1)>", "<svg></p><style><a id=\"</style><img src=1 onerror=alert(1)>\">", "<!--><img src=x onerror=alert(1)>-->",
    "<div style=\"position:fixed;inset:0;background:red\">x</div>", "<div style=\"background:url(javascript:alert(1))\">x</div>",
    "<span id=\"location\">x</span>", "<span id=\"config\">x</span>", "<img src=\"blob:https://evil.example/../x\">", "<span data-load-src=\"https://evil.example/x.png\">x</span>",
    "<form action=\"https://evil.example\"><input name=x></form>", "<meta http-equiv=\"refresh\" content=\"0;url=javascript:alert(1)\">",
    "<base href=\"https://evil.example/\">", "<a href=\"https://ok.example\" target=\"_self\">x</a>",
    "<scr<script>ipt>alert(1)</script>", "<img src=x onerror=alert(1)", "<<script>script>alert(1)<</script>/script>",
  ];
  const bad = HOSTILE.filter((h) => !inert(S(h))).map((h) => [h, whyActive(S(h)), S(h)]);
  check("preview-sanitize-hostile-inert", bad.length === 0, bad);
  const keep = [
    ['<a href="https://ok.example/x">x</a>', '<a href="https://ok.example/x" target="_blank" rel="noopener noreferrer">x</a>'],
    ['<a href="#sec-3">x</a>', '<a href="#sec-3">x</a>'],
    ['<a href="https://ok.example" target="_blank" rel="opener">x</a>', '<a href="https://ok.example" target="_blank" rel="noopener noreferrer">x</a>'], ['<a href="javascript:alert(1)">x</a>', "<a>x</a>"],
    ['<div class="p" id="sec-2" onclick="x()">t</div>', '<div class="p" id="sec-2">t</div>'], ['<span id="config">x</span>', "<span>x</span>"],
    ['<img class="graphic" src="' + BLOB + '" alt="a">', '<img class="graphic" src="' + BLOB + '" alt="a">'],
    ['<section class="slide" data-frame="1" style="aspect-ratio:128/96;--sfs:3.032">x</section>', '<section class="slide" data-frame="1" style="aspect-ratio:128/96;--sfs:3.032">x</section>'],
    ['<div style="position:fixed;top:0;color:red">x</div>', '<div style="top:0;color:red">x</div>'],
    ['<svg width="10" viewBox="0 0 10 10"><path d="M0 0 L10 10" marker-end="url(#tk2)" onclick="x"/></svg>', '<svg width="10" viewBox="0 0 10 10"><path d="M0 0 L10 10" marker-end="url(#tk2)"/></svg>'],
    ["<math><mi>x</mi><maction><mi>y</mi></maction></math>", "<math><mi>x</mi></math>"], ["a < b & c > d", "a &lt; b & c &gt; d"],
    ["</svg><b>x</b>", "<b>x</b>"],
    ['<span data-load-src="https://evil.example/x.png" data-frame="2">x</span>', '<span data-frame="2">x</span>'],
  ];
  const off = keep.filter(([h, want]) => S(h) !== want).map(([h, want]) => [h, want, S(h)]);
  check("preview-sanitize-keeps-and-drops", off.length === 0, off);
  // (each of the pass's own guards pinned by an input it alone refuses, a review's surviving mutants at fc6efeb3)
  const guard = (name, ok, got) => check("preview-sanitize-guard-" + name, ok, got);
  // (an in-picture address, #ah, passes every value check but the href rule itself)
  const g1 = [S('<svg><a href="javascript:alert(1)"><path d="M0 0"/></a></svg>'), S('<svg><path xlink:href="#x" href="https://e.example" d="M0 0"/></svg>'), S('<svg><path href="#ah" xlink:href="#ah" d="M0 0"/></svg>')];
  guard("svg-href", g1.every((h) => !/href/i.test(h)), g1);
  // (url(x) passes VALUE, whose characters it is made of: only the url refusal drops it)
  const g2 = [S('<span style="background:url(https://e.example/t)">x</span>'), S('<span style="background:url(x)">x</span>'), S('<span style="background:url(x);color:red">x</span>')];
  guard("style-url", g2.every((h) => !/url|e\.example/i.test(h)) && /color:red/.test(g2[2]), g2);
  const g3 = S('<img src="data:text/html;base64,PHNjcmlwdD4=">');
  guard("data-html-picture", !/<img|data:text/i.test(g3), g3);
  const g4 = [S("a<script>alert(1)</script>b"), S("<style>body{color:red}</style>")];
  guard("script-style-contents", g4[0] === "ab" && g4[1] === "", g4);
  // (VALUE has no backslash, so it refuses an escape first: the explicit test is the second wall, pinned all the same)
  const g5 = [S('<span style="color:\\72 ed">x</span>'), S('<span style="color:red;background:\\75 rl(x)">x</span>')];
  guard("css-escape", !/\\/.test(g5.join("")) && g5[0] === "<span>x</span>" && /color:red/.test(g5[1]), g5);
  const g6 = [S('<svg><g id="location"><path id="forms" d="M0 0"/></g></svg>'), S('<svg><g id="ah"><path id="tk12" d="M0 0"/></g></svg>')];
  guard("svg-bare-word-id", !/id=/.test(g6[0]) && /id="ah"/.test(g6[1]) && /id="tk12"/.test(g6[1]), g6);
}

// ---- a live @interact's output (interact.ts, R0 A2): whole pieces kept within its bound, the oldest dropped, never a
// string cut from its end through a tag or an entity; each piece's text bounded before it is escaped
{
  const { keepOuts, OUTS_MAX, INTERACT_LIMITS } = await import("./interact.ts");
  const esc = (t) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const piece = (k) => '<pre class="si-out">' + esc(("<script>alert(" + k + ")</script> & 'x' ").repeat(150).slice(0, INTERACT_LIMITS.text)) + "</pre>";
  const pic = '<img class="sageplot" alt="a plot" src="data:image/png;base64,' + "A".repeat(2 * 2 ** 20) + '">';
  let parts = [], over = 0;
  for (let k = 0; k < 6000; k++) { parts = keepOuts(parts, k % 500 === 7 ? pic : piece(k)); if (parts.join("").length > OUTS_MAX) over++; }
  const outs = parts.join(""), whole = parts.every((p) => /^<(pre|img) [^>]*>/.test(p) && />$/.test(p));
  const cut = /&(?!(amp|lt|gt|quot|#39);)/.test(outs) || !outs.startsWith("<");
  check("interact-outs-whole-pieces", over === 0 && parts.length > 1 && whole && !cut && outs.length <= OUTS_MAX && outs.length > OUTS_MAX - 3 * 2 ** 20 && inert(outs), { over, n: parts.length, whole, cut, len: outs.length });
  check("interact-outs-latest-kept", parts[parts.length - 1] === piece(5999) && keepOuts([], "x".repeat(OUTS_MAX + 1)).length === 0, null);
  const src = readFileSync(new URL("./interact.ts", import.meta.url), "utf8");
  check("interact-outs-never-sliced-as-html", !/outs[^;\n]*\.slice\(-/.test(src) && /st\.parts = keepOuts\(st\.parts, h\)/.test(src), null);
  // (a display with nothing the page shows is an empty piece: never kept, so thousands of them in one update add no
  //  entries for each later piece to copy and join; Codex's R0 r2 #3)
  check("interact-outs-empty-not-kept", /if \(!h\) return; st\.parts = keepOuts\(st\.parts, h\)/.test(src), null);
}

// ---- opacity: a number from 0 to 1, nothing else
{
  const o = (v) => /opacity:([^;"]*)/.exec(safePreviewHtml('<span style="color:red;opacity:' + v + '">x</span>'))?.[1] ?? null;
  const got = ["0", "1", "0.5", ".25", "1.5", "-1", "50%", "calc(1)", "var(--x)", "inherit", "0.5 !important", "1e-9"].map(o);
  check("preview-opacity-a-number", JSON.stringify(got) === JSON.stringify(["0", "1", "0.5", ".25", ...Array(8).fill(null)]), got);
}

// ---- both places that put the preview into the page go through the pass
{
  const [ed, dr, rd] = ["editor", "drawn", "reader"].map((f) => readFileSync(new URL("./" + f + ".ts", import.meta.url), "utf8")), bu = readFileSync(new URL("./build.ts", import.meta.url), "utf8"), pg = readFileSync(new URL("./page.ts", import.meta.url), "utf8");
  check("preview-sanitize-at-both-sinks", (dr.match(/innerHTML/g) ?? []).length === 1 && /p\.innerHTML = o\.safe\(html\(h\)\)/.test(dr) && (ed.match(/safe: \w+/g) ?? []).join() === "safe: safePreviewHtml" && !/innerHTML|insertAdjacentHTML/.test(ed + rd) && /p\.innerHTML = safePreviewHtml\(it\.h\)/.test(bu) && !/innerHTML = it\.h\b/.test(bu)
    && /buildDeps = \[[^\]]*safePreviewHtml\] as const/.test(pg), null);
}

// ---- the caches' bounds: what they hold stays under CACHE_LIMITS (entries and UTF-16 units, each cache), an entry over
//      CACHE_LIMITS.entry is answered and never kept, and the answers are the same kept or not, before and after a clear
{
  const within = () => cacheSizes().every((c) => c.entries <= CACHE_LIMITS.entries && c.chars <= CACHE_LIMITS.chars);
  // (one tag over the entry bound: the same answer twice, and no cache grew by it)
  const big = '<span class="a" style="color:red;' + "margin-left:1px;".repeat(Math.ceil(CACHE_LIMITS.entry / 16) + 1) + '">x</span>';
  const s0 = JSON.stringify(cacheSizes()), b1 = safePreviewHtml(big), s1 = JSON.stringify(cacheSizes()), b2 = safePreviewHtml(big);
  const grew = cacheSizes().some((c, i) => c.chars - JSON.parse(s0)[i].chars >= CACHE_LIMITS.entry);
  check("preview-cache-oversized-not-kept", b1 === b2 && /margin-left/.test(b1) && !grew && s1 === JSON.stringify(cacheSizes()), { s0, s1, now: cacheSizes() });
  // (distinct tags of about CACHE_LIMITS.entry / 2 units each, enough to pass the units bound several times: never over
  //  it, and each answer the same as a cold one (a tag's answer read again after the caches were cleared))
  const tag = (k) => '<span class="c' + k + '" style="color:red;' + "padding-top:" + k + "px;".padEnd(Math.floor(CACHE_LIMITS.entry / 2) - 40, " ") + '">y</span>';
  const n = Math.ceil((3 * CACHE_LIMITS.chars) / (CACHE_LIMITS.entry / 2)), first = [];
  let ok = true;
  for (let k = 0; k < n; k++) { first.push(safePreviewHtml(tag(k))); if (!within()) { ok = false; break; } }
  const again = Array.from({ length: n }, (_, k) => safePreviewHtml(tag(k)));
  check("preview-cache-chars-bound", ok && within() && again.every((x, k) => x === first[k]) && cacheSizes().some((c) => c.chars > 0), { n, sizes: cacheSizes() });
  // (more distinct short tags than CACHE_LIMITS.entries: never more entries than the bound, answers unchanged)
  const short = (k) => `<span class="d${k}">z</span>`;
  const f2 = Array.from({ length: CACHE_LIMITS.entries * 2 + 7 }, (_, k) => safePreviewHtml(short(k)));
  check("preview-cache-entries-bound", within() && f2.every((x, k) => x === safePreviewHtml(short(k))) && f2[5] === '<span class="d5">z</span>', { sizes: cacheSizes(), f: f2[5] });
  // (what a cache keeps is a copy of its own, never a slice of the reply it was read from: a replaced plot's markup is
  //  let go, not kept alive by a style key read out of it; Codex's R0 r2 #4)
  const pv = readFileSync(new URL("../safe-preview.ts", import.meta.url), "utf8");
  check("preview-cache-keeps-own-copies", /c\.m\.set\(own\(k\), \(typeof v === "string" \? own\(v\) : v\)/.test(pv) && /const own = \(s: string\): string => JSON\.parse\(JSON\.stringify\(s\)\)/.test(pv), null);
}

console.log(failures ? `FAIL: ${failures} of ${checks}` : `ok: the LaTeX preview's last pass, ${checks} checks`);
process.exit(failures ? 1 : 0);
