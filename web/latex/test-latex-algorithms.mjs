// ci: checks.3 order=160 runner=bun
// Original articles. Check ordered text as well as the package fixtures' token counts.
// Keyword spelling and punctuation follow the TeX outputs for algorithmic-caps and algpseudocode.
// Frequency and labels: algorithms sections 3 and 5, algorithmicx sections 2.2 and 2.5.
import katex from "katex";
import { Engine } from "./engine/pipeline.mjs";
import * as render from "./engine/render.mjs";
render.installTables(await import("./engine/tables.mjs"));
render.installLengths(await import("./engine/lengths.mjs")); render.installLists(await import("./engine/lists.mjs"));
import { htmlText } from "../../bench/latex/fidelity.mjs";
import { safePreviewHtml } from "../safe-preview.ts";
import { installRefNames, installSageShow } from "./engine/render.mjs";
import * as refNamesCode from "./engine/refnames.mjs";
import * as sageShowCode from "./engine/sageshow.mjs";
installRefNames(refNamesCode); installSageShow(sageShowCode);

const tex = String.raw;
const doc = (pre, body) => tex`\documentclass{article}
${pre}
\begin{document}
${body}
\end{document}`;
const article = (packages, body) => doc(packages ? "\\usepackage{" + packages + "}" : "", body);
const caps = article("algorithm,algorithmic", tex`\begin{algorithm}[htbp]
\caption{Count $x$}\label{count}
\begin{algorithmic}[1]
\REQUIRE input
\ENSURE output
\FOR{each $x$}
  \IF{$x>0$}
    \STATE \textbf{keep} $x$\label{keep}
  \ELSE
    \WHILE{ready}
      \STATE wait
    \ENDWHILE
  \ENDIF
\ENDFOR
\end{algorithmic}
\end{algorithm}
See \ref{count}, line \ref{keep}.`);
const mixed = article("algorithm,algpseudocode", tex`\begin{figure}\caption{Map}\end{figure}
\begin{algorithm}[H]
\caption{Select}\label{select}
\begin{algorithmic}[2]
\Require queue
\Ensure result
\While{open}
  \For{each entry}
    \If{ready} \State save\label{save} \Else \State skip \EndIf
  \EndFor
\EndWhile
\end{algorithmic}
\end{algorithm}
\begin{algorithm}\caption{Finish}\label{finish}
\begin{algorithmic}\State Done\end{algorithmic}
\end{algorithm}
\begin{figure}\caption{Key}\end{figure}
See \ref{select}, \ref{save}, \ref{finish}.`);

let checks = 0, failures = 0;
function check(name, ok, got) {
  checks++;
  if (!ok) { failures++; console.log("FAIL", name, JSON.stringify(got)?.slice(0, 700)); }
}
const text = (h) => htmlText(h).replace(/\s+/g, " ").trim();
render.setKatex((s, o) => katex.renderToString(s, { ...o, output: "html" }), katex.__renderToHTMLTree);
const eng = new Engine();
const first = eng.update(caps);
check("needed only on use", first.needAlgorithms && !new Engine().update(article("", "plain")).needAlgorithms, first.needAlgorithms);
// The package guard contract. Check the meanings during expansion, including a
// cold render before the layout chunk is available, and edits of one warm engine.
const defined = tex`\ifdefined\State M\else m\fi\ifdefined\STATE C\else c\fi\ifdefined\algorithm F\else f\fi\ifdefined\algorithmic L\else l\fi`;
const load = tex`\usepackage{algpseudocode}`;
const pending = new Engine();
const cold = output(doc(load, defined), pending);
check("cold request", cold.needAlgorithms, cold.needAlgorithms);
const plain = output(doc("", defined));
check("cold unloaded meanings", !plain.needAlgorithms && plain.text === "mcfl", plain.text);
render.installAlgorithms(await import("./engine/algorithms.mjs"));
const loaded = output(doc(load, defined), pending);
check("cold loaded meanings", !loaded.needAlgorithms && loaded.text === "McfL", loaded.text);
const installed = output(caps, eng);
check("first expansion with commands", installed.stats.mode === "cold" && !installed.problems.length, installed.problems);

function output(src, engine = new Engine()) {
  const r = engine.update(src), html = r.chunks.join("\n");
  return { ...r, html, text: text(html) };
}
function row(name, src, want, indents, engine) {
  const r = output(src, engine);
  const margins = [...r.html.matchAll(/class="algline"[^>]*padding-left:([\d.]+)em/g)].map((m) => Number(m[1]));
  if (process.argv.includes("--report")) console.log(name, r.text, margins.join(","));
  check(name + "-text", r.text === want, r.text);
  check(name + "-indent", margins.join() === indents.join(), margins);
  check(name + "-clean", !r.needAlgorithms && r.stats.outcome === "ok" && !r.stats.renderErrors && !r.problems.length, r.problems);
  const drops = [];
  safePreviewHtml(r.html, (d) => drops.push(d));
  check(name + "-safe", !drops.length, drops);
  return r;
}
const a = row("caps", caps, "Algorithm 1 Count x Require: input Ensure: output 1: for each x do 2: if x > 0 then 3: keep x 4: else 5: while ready do 6: wait 7: end while 8: end if 9: end for See 1 , line 3 .",
  [0, 0, 0, 1, 2, 1, 2, 3, 2, 1, 0], eng);
check("warm labels", a.stats.mode === "unchanged" && a.stats.labels === 2 && /href="#algorithm-\d+">1</.test(a.html) && /href="#algline-\d+">3</.test(a.html), a.stats);
row("mixed", mixed, "Figure 1: Map Algorithm 1 Select Require: queue Ensure: result while open do 2: for each entry do if ready then 4: save else 6: skip end if 8: end for end while Algorithm 2 Finish Done Figure 2: Key See 1 , 4 , 2 .",
  [0, 0, 0, 1.5, 3, 4.5, 3, 4.5, 3, 1.5, 0, 0]);
row("reset", article("algorithmic", tex`\begin{algorithmic}[0]\STATE red\end{algorithmic}
\begin{algorithmic}[2]\STATE blue\STATE green\STATE gold\end{algorithmic}
\begin{algorithmic}[1]\STATE black\end{algorithmic}`), "red blue 2: green gold 1: black", [0, 0, 0, 0, 0]);

const order = output(article("algorithm,algpseudocode", tex`\begin{algorithm}
\begin{algorithmic}[1]
\If{check \cite{test}}\State read \cite{body}\label{read}\EndIf
\end{algorithmic}
\caption{After \cite{title}}\label{after}
\end{algorithm}
See \ref{read} and \ref{after}.`));
check("caption placed first", order.text.startsWith("Algorithm 1 After") && order.text.endsWith("See 2 and 1 ."), order.text);
check("source order once", order.stats.refs === 5 && order.stats.labels === 2 && order.cites.keys.join() === "test,body,title", [order.stats, order.cites]);
const after = row("after", article("algorithm,algpseudocode", tex`\begin{algorithm}No title\end{algorithm}
\begin{algorithm}\caption{Late label}
\begin{algorithmic}[1]
\If{first}\State \Return yes\ElsIf{second}\State \Return maybe\Else\State \Return no\EndIf
\end{algorithmic}\label{late}\end{algorithm}
See \ref{late}.`), "No title Algorithm 1 Late label 1: if first then 2: return yes 3: else if second then 4: return maybe 5: else 6: return no 7: end if See 1 .",
  [0, 1.5, 0, 1.5, 0, 1.5, 0]);
check("float target restored", /href="#algorithm-\d+">1</.test(after.html), after.html);
const code = output(article("algorithmic", tex`\begin{algorithmic}[1]
\IF{\sage{1}}\STATE \sage{2}\ENDIF\RETURN \sage{3}
\end{algorithmic}`));
check("code items shown once", code.sageItems.map((it) => it.err || it.code).join() === "1,2,3" &&
  code.text === "1: if Sage item 1: not run then 2: Sage item 2: not run 3: end if 4: return Sage item 3: not run", code.text);
const unsafe = output(article("algorithm,algpseudocode", tex`\begin{algorithm}\caption{<script>}
\begin{algorithmic}\If{<svg>}\State <img>\EndIf\end{algorithmic}\end{algorithm}`));
check("escaped content", unsafe.text === "Algorithm 1 <script> if <svg> then <img> end if" && !/<(img|script|svg)>/.test(unsafe.html), unsafe.html);
const bad = (name, src, problem) => {
  const r = output(src, eng);
  check(name, r.problems.some((p) => p.name === problem), r.problems);
};
bad("undeclared float", article("", tex`\begin{algorithm}x\end{algorithm}`), "algorithm");
bad("undeclared list", article("algorithm", tex`\begin{algorithmic}\State x\end{algorithmic}`), "algorithmic");
bad("wrong dialect", article("algorithmic", tex`\begin{algorithmic}\State x\end{algorithmic}`), "State");
bad("outside", article("algpseudocode", tex`\State x`), "State");
bad("wrong end", article("algpseudocode", tex`\begin{algorithmic}\If{x}\EndFor\end{algorithmic}`), "algorithmic");
bad("open", article("algorithmic", tex`\begin{algorithmic}\FOR{x}\STATE y\end{algorithmic}`), "algorithmic");
bad("bad option", article("algpseudocode", tex`\begin{algorithmic}[abc]\State x\end{algorithmic}`), "algorithmic");
bad("custom command", article("algpseudocode", tex`\begin{algorithmic}\State \Call{Get}{x}\end{algorithmic}`), "Call");
bad("other package", article("algorithm2e", tex`\begin{algorithm}x\end{algorithm}`), "algorithm2e");
bad("package option", mixed.replace("{algorithm,algpseudocode}", "[noend]{algpseudocode}"), "algpseudocode");
bad("double else", article("algpseudocode", tex`\begin{algorithmic}\If{x}\Else\Else\EndIf\end{algorithmic}`), "algorithmic");
bad("missing test", article("algpseudocode", tex`\begin{algorithmic}\While\State x\EndWhile\end{algorithmic}`), "algorithmic");
bad("invalid placement", article("algorithm", tex`\begin{algorithm}[weird]x\end{algorithm}`), "algorithm");
bad("mixed dialects", article("algpseudocode,algorithmic", tex`\begin{algorithmic}\State x\end{algorithmic}`), "algorithmic");
bad("counter override", article("algorithm", tex`\setcounter{algorithm}{9}\begin{algorithm}\caption{Ten}\end{algorithm}`), "algorithm");
bad("custom float number", article("algorithm", tex`\renewcommand{\thealgorithm}{\Roman{algorithm}}\begin{algorithm}\caption{Ten}\end{algorithm}`), "algorithm");
bad("custom float name", article("algorithm", tex`x\end{document}`).replace("\\begin{document}", tex`\floatname{algorithm}{Procedure}\begin{document}\begin{algorithm}\caption{Ten}\end{algorithm}`), "algorithm");
bad("custom line number", article("algpseudocode", tex`\algrenewcommand{\alglinenumber}[1]{#1.}\begin{algorithmic}[1]\State x\end{algorithmic}`), "algorithmic");
bad("custom statement", article("algpseudocode", tex`\algnewcommand{\Input}{\State}\begin{algorithmic}[1]\State x\end{algorithmic}`), "algnewcommand");
bad("passed options", mixed.replace("\\usepackage", tex`\PassOptionsToPackage{noend}{algpseudocode}\usepackage`), "algpseudocode");
bad("passed options, the package named by a macro", mixed.replace("\\usepackage", tex`\def\p{algpseudocode}\PassOptionsToPackage{noend}{\p}\usepackage`), "algpseudocode");
bad("undeclared plain list", article("", tex`\begin{algorithmic}x\end{algorithmic}`), "algorithmic");
// (settings in an expanded input have the same diagnostic contract as main-file settings)
function includedSetting(name, pre, setup, body, pkg) {
  const src = doc(pre, body), engine = new Engine();
  const r = engine.update(src, { inputs: { files: new Map([["setup.tex", setup]]), resolve: (n) => n === "setup" || n === "setup.tex" ? { key: "setup.tex" } : { why: "not found", absent: true } } });
  const html = r.chunks.join("");
  check(name, r.problems.some((p) => p.name === pkg || p.name === "algorithmic" || p.name === "algorithm") && !html.includes('class="algline"') && !html.includes('<b>Algorithm 1</b>'), r.problems);
}
const endLines = tex`\begin{algorithmic}[1]\If{ready}\State work\EndIf\State done\label{last}\end{algorithmic} See line~\ref{last}.`;
includedSetting("included noend diagnosed", tex`\input{setup}`, tex`\usepackage[noend]{algpseudocode}`, endLines, "algpseudocode");
includedSetting("included classic noend diagnosed", tex`\input{setup}`, tex`\usepackage[noend]{algorithmic}`, endLines.replace(/\\(If|State|EndIf)/g, (_, n) => "\\" + n.toUpperCase()), "algorithmic");
includedSetting("included section numbering diagnosed", tex`\input{setup}`, tex`\usepackage[section]{algorithm}`, tex`\section{Start}\begin{algorithm}[H]\caption{Choose}\label{a}Work\end{algorithm} See Algorithm~\ref{a}.`, "algorithm");
includedSetting("included counter diagnosed", tex`\usepackage{algorithm}`, tex`\setcounter{algorithm}{4}\begin{algorithm}[H]\caption{Choose}\label{a}Work\end{algorithm} See Algorithm~\ref{a}.`, tex`\input{setup}`, "algorithm");
for (const cmd of ["stepcounter", "refstepcounter"]) {
  includedSetting("included " + cmd + " diagnosed", tex`\usepackage{algorithm}`, "\\" + cmd + tex`{algorithm}\begin{algorithm}[H]\caption{Choose}\label{a}Work\end{algorithm} See Algorithm~\ref{a}.`, tex`\input{setup}`, "algorithm");
}
bad("global noend diagnosed", doc(tex`\usepackage{algpseudocode}`, endLines).replace("{article}", "[noend]{article}"), "algpseudocode");

const shadow = new Engine().update(caps, { inputs: { files: new Map(), resolve: () => ({ why: "not read yet" }) } });
check("pending package stays pending", shadow.problems.some((p) => p.name === "algorithmic" && p.kind === "environment") && !shadow.chunks.join("").includes("algline"), shadow.problems);
eng.update(caps);
const edit = output(caps.replace("[1]", "[3]"), eng);
check("updated frequency", edit.text === a.text.replace(/(?:1|2|4|5|7|8): /g, ""), edit.text);
const malformed = output(article("algorithmic", tex`\begin{algorithmic}$a$\STATE test \cite{one}\end{algorithmic}`));
check("fallback keeps content once", malformed.problems.some((p) => p.name === "algorithmic") && malformed.text.includes("a") && malformed.stats.refs === 1, malformed.text);

// Branches, package lists and document definitions must be decided by expansion.
// These are preview contract checks, separate from the five pdfLaTeX articles.
function guard(name, pre, body, want, problems = "") {
  const src = doc(pre, body), r = output(src, eng);
  const got = r.problems.map((p) => p.kind + ":" + p.name).join();
  if (process.argv.includes("--report")) console.log(name, r.text, got);
  check(name, r.text === want && got === problems && !r.needAlgorithms && r.stats.outcome === "ok" && !r.stats.renderErrors, [r.text, got]);
}
const list = tex`\begin{algorithmic}[1]\State \Return x\end{algorithmic}`;
const title = tex`\begin{algorithm}\caption{One}\end{algorithm}`;
guard("unloaded warm", "", defined, "mcfl");
guard("without package", tex`\newcommand{\State}{DOC}`, tex`\State`, "DOC");
guard("skipped declaration", tex`\iffalse\usepackage{algpseudocode}\fi`, defined, "mcfl");
guard("stored declaration", tex`\def\later{\usepackage{algorithmic}}`, defined, "mcfl");
guard("before load", tex`\newcommand{\Return}{DOC }` + load, list, "1: DOC x");
guard("after load", load + tex`\newcommand{\Return}{BAD}`, list, "1: return x", "redefined:Return");
guard("renew after", load + tex`\renewcommand{\Return}{DOC }`, list, "1: DOC x");
guard("provide after", load + tex`\providecommand{\Return}{BAD}`, list, "1: return x");
guard("comma usepackage", tex`\usepackage{algorithmic, algorithm}`, defined, "mCFL");
guard("comma RequirePackage", tex`\RequirePackage{algorithm, algpseudocode}`, title + list, "Algorithm 1 One 1: return x");
guard("macro load", tex`\newcommand{\load}{\RequirePackage}\load{algpseudocode}`, list, "1: return x");
guard("classic before", tex`\newcommand{\STATE}{DOC}\RequirePackage{algorithmic}`, tex`\STATE`, "DOC");
guard("classic after", tex`\usepackage{algorithmic}\newcommand{\STATE}{BAD}`,
  tex`\begin{algorithmic}[1]\STATE yes\end{algorithmic}`, "1: yes", "redefined:STATE");
guard("classic renew", tex`\usepackage{algorithmic}\renewcommand{\STATE}{DOC}`, tex`\STATE`, "DOC");
guard("alias and renew", load + tex`\let\saved\State\renewcommand{\State}{DOC}`,
  tex`\begin{algorithmic}[1]\saved \State\end{algorithmic}`, "1: DOC");
guard("group restore", load, tex`{\renewcommand{\State}{DOC}\State}` + list, "DOC 1: return x");
guard("float after", tex`\usepackage{algorithm}\newcommand{\algorithm}{BAD}`, title, "Algorithm 1 One", "redefined:algorithm");
guard("own float", tex`\newenvironment{algorithm}{left }{ right}\usepackage{algorithm}`,
  tex`\begin{algorithm}mine\end{algorithm}`, "left mine right");
guard("own list", load + tex`\renewenvironment{algorithmic}{left }{ right}`,
  tex`\begin{algorithmic}mine\end{algorithmic}`, "left mine right");
guard("own list before", tex`\newenvironment{algorithmic}{left }{ right}` + load,
  tex`\begin{algorithmic}mine\end{algorithmic}`, "left mine right");
guard("float renew", tex`\usepackage{algorithm}\renewcommand{\algorithm}{DOC }`,
  tex`\begin{algorithm}mine\end{algorithm}`, "DOC mine");
guard("before and after in one preamble", tex`\ifdefined\State\def\seen{BAD}\else\def\seen{before}\fi` + load,
  tex`\seen{} \ifdefined\State after\fi`, "before after");
guard("warm reloaded", load, defined, "McfL");
guard("warm removed", "", defined, "mcfl");
const extra = output(doc(load, tex`\begin{algorithmic}[1]\State x \Function{Do}{x}\Call{Do}{y}\EndFunction\Comment{done}\end{algorithmic}`));
check("unsupported stays visible", ["Function", "Call", "EndFunction", "Comment"].every((name) =>
  extra.problems.some((p) => p.name === name) && extra.text.includes("\\" + name)), extra.text);
const duplicate = output(doc(load, tex`\newcommand{\State}{BAD}` + list));
check("body collision", duplicate.problems.length === 1 && duplicate.problems[0].kind === "redefined" && duplicate.problems[0].name === "State" &&
  duplicate.text.endsWith("1: return x") && !duplicate.text.includes("BAD"), duplicate.text);
const undefinedRow = output(doc(load + tex`\let\State\undefined`, list));
check("undefined row stays visible", !undefinedRow.html.includes("algline") && undefinedRow.problems.some((p) => p.name === "State"), undefinedRow.problems);
// Line counters, a row's own words, \Return and skipped declarations: what pdfLaTeX (TeX Live 2025) prints.
const px = load, cl = tex`\usepackage{algorithmic}`, alg = (s, n = "[1]") => "\\begin{algorithmic}" + n + s + "\\end{algorithmic}";
const input = tex`\renewcommand{\algorithmicrequire}{\textbf{Input:}}`;
guard("line set", px, alg(tex`\State a\setcounter{ALG@line}{9}\State b\label{x}`) + tex` See \ref{x}.`, "1: a 10: b See 10 .");
guard("line set, algorithmic", cl, alg(tex`\STATE a\setcounter{ALC@line}{9}\STATE b\label{x}`) + tex` See \ref{x}.`, "1: a 10: b See 10 .");
guard("line set first", px, alg(tex`\setcounter{ALG@line}{9}\State b\State c`), "10: b 11: c");
guard("line set in a row", px, alg(tex`\State\setcounter{ALG@line}{9}a\State b`), "1: a 10: b");
guard("line added to", px, alg(tex`\State a\addtocounter{ALG@line}{-1}\State b`), "1: a 1: b");
guard("line stepped", px, alg(tex`\State a\stepcounter{ALG@line}\State b\refstepcounter{ALG@line}\State c`), "1: a 3: b 5: c");
guard("line set before the list", px, tex`\setcounter{ALG@line}{9}` + alg(tex`\State a\State b`), "1: a 2: b");
guard("line set, every second", px, alg(tex`\State a\setcounter{ALG@line}{9}\State b\State c`, "[2]"), "a 10: b c");
guard("line set to a counter's value", px + tex`\newcounter{q}\setcounter{q}{4}`, alg(tex`\State a\setcounter{ALG@line}{\value{q}}\State b`), "1: a 5: b");
guard("line set, every second, by rows", px, alg(tex`\setcounter{ALG@line}{5}\State a\State b\State c\State d`, "[2]"), "a 7: b c 9: d");
guard("line set to an expression", px, alg(tex`\State a\setcounter{ALG@line}{\numexpr 3+4\relax}\State b\addtocounter{ALG@line}{\numexpr-2\relax}\State c`), "1: a 8: b 7: c");
guard("line set to what isn't read", px, alg(tex`\State a\setcounter{ALG@line}{\foo}\State b`), "1: a \\foo 2: b", "command:foo");
guard("own words", px + input, alg(tex`\Require a\Ensure b\If{x}\State b\EndIf`), "Input: a Ensure: b 1: if x then 2: b 3: end if");
guard("own words, algorithmic", cl + input + tex`\renewcommand{\algorithmicensure}{\textbf{Output:}}`, alg(tex`\REQUIRE a\ENSURE b\STATE b`), "Input: a Output: b 1: b");
guard("own words, \\algrenewcommand", px + tex`\algrenewcommand\algorithmicrequire{\textbf{Input:}}`, alg(tex`\Require a\State b`), "Input: a 1: b");
guard("own words in every row", px + tex`\renewcommand{\algorithmicif}{\textbf{si}}\renewcommand{\algorithmicthen}{\textbf{alors}}\renewcommand{\algorithmicend}{\textbf{fin}}\renewcommand{\algorithmicelse}{\textbf{sinon}}\renewcommand{\algorithmicreturn}{\textbf{rendre}}`,
  alg(tex`\If{x}\State b\ElsIf{y}\State c\Else\State \Return d\EndIf\For{z}\State e\EndFor\While{w}\State f\EndWhile`),
  "1: si x alors 2: b 3: sinon si y alors 4: c 5: sinon 6: rendre d 7: fin si 8: for z do 9: e 10: fin for 11: while w do 12: f 13: fin while");
guard("own words in every row, algorithmic", cl + tex`\renewcommand{\algorithmicif}{\textbf{si}}\renewcommand{\algorithmicthen}{\textbf{alors}}\renewcommand{\algorithmicendif}{\textbf{finsi}}\renewcommand{\algorithmicelse}{\textbf{sinon}}\renewcommand{\algorithmicreturn}{\textbf{rendre}}`,
  alg(tex`\IF{x}\STATE b\ELSIF{y}\STATE c\ELSE\RETURN d\ENDIF\FOR{z}\STATE e\ENDFOR\WHILE{w}\STATE f\ENDWHILE`),
  "1: si x alors 2: b 3: sinon si y alors 4: c 5: sinon 6: rendre d 7: finsi 8: for z do 9: e 10: end for 11: while w do 12: f 13: end while");
guard("own else-if", cl + tex`\renewcommand{\algorithmicelsif}{\textbf{ousi}}\renewcommand{\algorithmicend}{\textbf{fin}}`, alg(tex`\IF{x}\STATE b\ELSIF{y}\STATE c\ENDIF`), "1: if x then 2: b 3: ousi y then 4: c 5: fin if");
guard("own words in a group", px, "{" + input + alg(tex`\Require a\State b`) + "}" + alg(tex`\Require a\State b`), "Input: a 1: b Require: a 1: b");
guard("own words in the list", px, alg(input + tex`\Require a\State b`), "Input: a 1: b");
// (a list the layout declines shows its commands, as written, without the words of its rows run together)
{ const r = output(doc(cl + input, alg(tex`\REQUIRE a\FOR{b}\STATE c\FOO\COMMENT{d}`)));
  check("own words, a list not laid out", r.text.includes("\\REQUIRE a") && r.text.includes("\\FOR b") && !r.text.includes("Input:"), r.text); }
guard("return in a row", px, alg(tex`\State A \Return B\State \Return C\If{x} \Return D\EndIf\State {\Return E}\State\Return\State f`),
  "1: A return B 2: return C 3: if x then return D 4: end if 5: return E 6: return 7: f");
guard("return in a group", px, alg(tex`\State \textit{A \Return B} c`), "1: A return B c");
guard("skipped options", tex`\iffalse\usepackage[noend]{algpseudocode}\fi` + px, alg(tex`\State a\State b`), "1: a 2: b");
guard("commented settings", px + "\n%\\algnewcommand{\\X}{}\n", alg(tex`\State a`), "1: a");
{ const files = new Map([["setup.tex", input]]), r = new Engine().update(doc(px + tex`\input{setup}`, alg(tex`\Require a\State b`)), { inputs: { files, resolve: (n) => /^setup/.test(n) ? { key: "setup.tex" } : { why: "not found" } } });
  check("own words from an input", !r.problems.length && text(r.chunks.join("")) === "Input: a 1: b", text(r.chunks.join(""))); }
{ const r = output(doc("", tex`A\setcounter{ALG@line}{9}B`)); check("line counter without the package", r.text === "AB", [r.text, r.problems]); }
const included = new Engine().update(doc(tex`\input{setup}`, list), { inputs: {
  files: new Map([["setup.tex", load]]), resolve: (n) => /^setup(?:\.tex)?$/.test(n) ? { key: "setup.tex" } : { why: "not found" },
} });
check("included load", !included.problems.length && text(included.chunks.join("")) === "1: return x", included.problems);
// (a package's name not typed yet, its options there: \usepackage[utf8]{} threw, and nothing was rendered)
for (const [what, pre] of [["usepackage", tex`\usepackage[utf8]{}`], ["RequirePackage", tex`\RequirePackage[a]{}`], ["PassOptionsToPackage", tex`\PassOptionsToPackage{a}{}`], ["a comma alone", tex`\usepackage[utf8]{,}`]]) {
  let got; try { got = output(doc(pre + load, list)); } catch (e) { got = { text: String(e) }; }
  check("no package name: " + what, got.text.includes("return x"), got.text);
}
console.log((failures ? "FAIL: " + failures + " of " : "ok: ") + checks + " algorithm checks");
if (failures) process.exit(1);
