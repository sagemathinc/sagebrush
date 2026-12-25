// ci: web-browser/board-unit.2 order=129 runner=bun
// A beamer deck as a talk writes it (William's, Dec 9 2026: a deck with columns, the metropolis theme, its colours, a
// title page, a standout frame and an appendix), each feature in a small fixture of its own with neutral text: how the
// preview draws it, against what TeX Live's beamer and metropolis draw (their manuals and their output only).
//   bun web/latex/test-latex-beamer-deck.mjs
import katex from "katex";
import { applyStep } from "./overlay.ts";
import { Engine } from "./engine/pipeline.mjs";
import { setKatex, installTables, installLengths, installBeamer } from "./engine/render.mjs";
installTables(await import("./engine/tables.mjs"));
installLengths(await import("./engine/lengths.mjs"));
import * as beamer from "./engine/beamer.mjs";

setKatex(katex.renderToString, katex.__renderToHTMLTree);
installBeamer(beamer);
let checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + " " + JSON.stringify(detail).slice(0, 600)); };
const deck = (pre, body) => new Engine({}).update("\\documentclass[aspectratio=169]{beamer}\n" + pre + "\\begin{document}\n" + body + "\n\\end{document}\n", {});
const html = (r) => r.chunks.join("");

// ---- beamer User Guide §12.4, checked with pdflatex and pdftotext -layout on small frames.
// The default template hides the numbers on the slides, but \ref still sees the counters.
{
  const pre = "\\newtheorem{proposition}{Proposition}\n";
  const frame = (body) => "\\begin{frame}" + body + "\\end{frame}";
  for (const [name, title, italic] of [
    ["theorem", "Theorem", true], ["corollary", "Corollary", true], ["fact", "Fact", true], ["lemma", "Lemma", true],
    ["problem", "Problem", true], ["solution", "Solution", true], ["proposition", "Proposition", true],
    ["definition", "Definition", false], ["definitions", "Definitions", false], ["example", "Example", false], ["examples", "Examples", false],
  ]) {
    const r = deck(pre, frame("\\begin{" + name + "}Text.\\end{" + name + "}")), h = html(r);
    const kind = name.startsWith("example") ? "exampleblock" : "block";
    check(!r.problems.length && h.includes('class="bblock ' + kind + '"') && h.includes('<div class="bblock-title">' + title + '</div><div class="bblock-body"><div class="p">' + (italic ? '<span class="it">Text.</span>' : 'Text.') + '</div>'), name + ": unnumbered block, body font", { h, p: r.problems });
  }
  const refs = html(deck(pre, frame("\\begin{theorem}\\label{a}First.\\end{theorem}\\begin{definition}\\label{b}Second.\\end{definition}\\begin{example}\\label{c}Third.\\end{example}") +
    frame("\\begin{proposition}\\label{d}Fourth.\\end{proposition}Refs: \\ref{a}, \\ref{b}, \\ref{c}, \\ref{d}.")));
  check(refs.replace(/<[^>]+>/g, "").includes("Refs: 1, 2, 3, 1."), "shared theorem counter, proposition's own counter", refs);
  const h = html(deck(pre, frame("\\begin{theorem}<2->[Fundamental Theorem, part 1]First.\\end{theorem}\\begin{proof}<3->Done.\\end{proof}")));
  check(h.includes('data-steps="3"') && /class="bblock block ov" data-ov="2-" data-ovm="uncover"[^>]*><div class="bblock-title">Theorem \(Fundamental Theorem, part 1\)<\/div>/.test(h) && !h.includes("2-&gt;"), "theorem and its note uncovered together", h);
  // The QED mark is drawn in the PDF (a hollow square at the right), absent from its extracted text.
  check(/class="bblock block ov" data-ov="3-" data-ovm="uncover"[^>]*><div class="bblock-title">Proof\.<\/div>/.test(h) && /Done\.<span class="qed"[^>]*>□<\/span>/.test(h), "Proof. and its final square on step 3", h);
  const s = html(deck(pre, frame("\\begin{proposition}[Test]<2->Second.\\end{proposition}\\begin{proof}[Sketch]<3->Done.\\qedhere\\end{proof}")));
  check(s.includes('data-steps="3"') && /data-ov="2-"[^>]*><div class="bblock-title">Proposition \(Test\)<\/div>/.test(s) && /data-ov="3-"[^>]*><div class="bblock-title">Sketch\.<\/div>/.test(s) && (s.match(/□/g) ?? []).length === 1 && !s.includes("&gt;"), "spec after note or proof name, one square with \\qedhere", s);
  const e = html(deck("", frame("\\begin{theorem}[]Again.\\end{theorem}\\begin{proof}[Explicit.]Here.\\end{proof}")));
  check(e.includes('class="bblock-title">Theorem</div>') && e.includes('class="bblock-title">Explicit.</div>'), "empty note and already punctuated proof name", e);
  const m = html(deck("", frame("\\begin{proof}Display \\[x\\qedhere\\]\\end{proof}")));
  check(/class="katex-tag">.*□/.test(m) && !m.includes('class="qed"'), "display \\qedhere: the square on that row only", m);
  const a = html(deck("", frame("\\begin{block}{Test}<2->Hi.\\end{block}\\begin{example}<only@3->[Sample]One.\\end{example}\\begin{lemma}<alert@4->Alert.\\end{lemma}")));
  check(a.includes('data-steps="4"') && /data-ov="2-" data-ovm="uncover"[^>]*><div class="bblock-title">Test/.test(a) && /class="bblock exampleblock ov" data-ov="3-" data-ovm="only"[^>]*><div class="bblock-title">Example \(Sample\)/.test(a) && a.includes('class="bblock-body ov" data-ov="4-" data-ovm="alert"'), "block overlay and example action, alert leaves lemma visible", a);
  const doc = (cls, pre, body) => new Engine({}).update("\\documentclass" + cls + "\n" + pre + "\\begin{document}\n" + body + "\n\\end{document}\n", {});
  // pdfLaTeX twice (Beamer 3.71), pdftotext -layout. Template changes stay local to a frame.
  const prop = "\\begin{proposition}[Test]First\\end{proposition}";
  const numbered = html(deck("\\setbeamertemplate{theorems}[numbered]" + pre,
    frame(prop) + frame("\\setbeamertemplate{theorems}[ams style]" + prop) + frame(prop)));
  check(numbered.includes('class="bblock-title">Proposition 1 (Test)</div>') && numbered.includes('class="bblock-title">Proposition 3 (Test)</div>'), "numbered theorem template and restoration", numbered);
  check(numbered.includes('class="bblock-title">Proposition 2 (Test).</div>'), "ams style: period after note", numbered);
  const starred = html(deck("\\setbeamertemplate{theorems}[ams style]\\newtheorem*{aside}{Aside}", frame("\\begin{aside}[Cool]Yes\\end{aside}\\begin{lemma}One\\end{lemma}")));
  check(starred.includes('class="bblock-title">Aside (Cool).</div>') && starred.includes('class="bblock-title">Lemma 1.</div>'), "ams style: starred and shared", starred);
  const inline = html(doc("[noamsthm]{beamer}", pre, frame(prop)));
  check(!inline.includes("bblock") && inline.replace(/<[^>]+>/g, "").includes("Proposition 1 (Test) First"), "noamsthm: numbered inline, no period", inline);
  const note = html(deck("", "\\section{One}" + frame("\\begin{theorem}First\\end{theorem}\\begin{lemma}[Main\\label{n}]\\label{b}Second\\end{lemma}Refs: \\ref{n}, \\ref{b}.")));
  check(/id="(thm-\d+)"><div class="bblock-title">Lemma \(Main\).*Refs: <a class="ref" href="#\1">2<\/a>, <a class="ref" href="#\1">2<\/a>\./.test(note), "note and body link to the second theorem", note);
  const plainNote = html(doc("[noamsthm]{beamer}", pre, frame("\\begin{proposition}First\\end{proposition}\\begin{proposition}[Test\\label{n}]\\label{b}Second\\end{proposition}Refs: \\ref{n}, \\ref{b}.")));
  check(plainNote.replace(/<[^>]+>/g, "").includes("Proposition 2 (Test) SecondRefs: 2, 2."), "noamsthm: inline note and body", plainNote);
  const sections = html(doc("[envcountsect]{beamer}", "", "\\section{First}" + frame("\\begin{lemma}\\label{a}One.\\end{lemma}") +
    "\\section*{Extra}" + frame("\\begin{lemma}\\label{b}Two.\\end{lemma}") + "\\appendix\\section{Last}" +
    frame("\\begin{lemma}\\label{c}Three.\\end{lemma}Refs: \\ref{a}, \\ref{b}, \\ref{c}.")));
  check(sections.replace(/<[^>]+>/g, "").includes("Refs: 1.1, 2.1, 3.1."), "envcountsect: starred and appendix sections", sections);
  const reset = html(deck("", frame("\\setcounter{theorem}{9}\\begin{lemma}\\label{a}Tenth\\end{lemma}\\begin{theorem}\\label{b}Eleventh\\end{theorem}\\ref{a}, \\ref{b}")));
  check(reset.replace(/<[^>]+>/g, "").includes("10, 11"), "setcounter: shared theorem counter", reset);
  const capitals = html(deck("", frame("\\begin{proof}[Proof of A.]Done.\\end{proof}\\begin{proof}[Proof of B!]Done.\\end{proof}")));
  check(capitals.includes('class="bblock-title">Proof of A..</div>') && capitals.includes('class="bblock-title">Proof of B!.</div>'), "proof punctuation after capitals", capitals);
  // The PDF keeps the heading blue. The body alone turns red on the alert step.
  const combined = html(deck("", frame("\\begin{lemma}<2-| alert@3>[Key]Later\\end{lemma}")));
  const solo = html(deck("", frame("\\begin{lemma}<alert@2->[Key]Later\\end{lemma}")));
  check(combined.includes('data-steps="3"') && combined.includes('class="bblock block ov" data-ov="2-" data-ovm="uncover"') &&
    combined.includes('Lemma (Key)</div><div class="bblock-body ov" data-ov="3" data-ovm="alert"') && combined.includes(">Later<"), "combined reveal and alert", combined);
  check(solo.includes('data-steps="2"') && solo.includes('class="bblock block"') && solo.includes('class="bblock-body ov" data-ov="2-" data-ovm="alert"'), "alert alone never hides the lemma", solo);
  // pdfLaTeX: two steps; each lemma appears and is highlighted on the same step (every + in one specification is one step)
  const rel = html(deck("", frame("\\begin{lemma}<+-| alert@+>First\\end{lemma}\\begin{lemma}<+-| alert@+>Second\\end{lemma}")));
  check(rel.includes('data-steps="2"') && rel.includes('data-ov="1-" data-ovm="uncover"') && rel.includes('data-ov="1" data-ovm="alert"') &&
    rel.includes('data-ov="2-" data-ovm="uncover"') && rel.includes('data-ov="2" data-ovm="alert"'), "relative reveal and alert share one step", rel);
  // pdfLaTeX: "2026 Results" kept, and the lemma after \setcounter{theorem}{3} is 4
  const digits = html(deck("", frame("\\setcounter{theorem}{3}2026 Results\\begin{lemma}\\label{x}Second\\end{lemma}Ref: \\ref{x}.")));
  check(digits.replace(/<[^>]+>/g, "").includes("2026 Results") && digits.replace(/<[^>]+>/g, "").includes("Ref: 4."), "theorem counter value ends before following digits", digits);
  // Exercise the presenter's actual step changes in both directions.
  const active = new Set();
  const el = { classList: { toggle: (name, on) => on ? active.add(name) : active.delete(name) },
    getAttribute: (name) => name === "data-ov" ? "3" : "alert", style: {}, setAttribute() {} };
  const slide = { querySelectorAll: (q) => q === ".ov[data-ov]" ? [el] : [] };
  const states = [2, 3, 2].map((step) => { applyStep(slide, step); return active.has("alert"); });
  check(states.join() === "false,true,false" && !el.style.visibility, "alert toggles without hiding", states);
  const labels = html(deck("", frame("\\begin{theorem}<2->\\label<2>{t}Text\\end{theorem}Ref: \\ref{t}.") +
    frame("\\begin{example}<only@2->\\label{o}Other\\end{example}Ref: \\ref{o}.")));
  check(labels.includes('data-ov="2-" data-ovm="uncover"') && labels.includes('>Text</span>') && labels.includes('Ref: <a class="ref" href="#thm-1">1</a>.'), "explicit overlay label", labels);
  check(labels.includes('data-ov="2-" data-ovm="only"') && labels.includes('Ref: <span class="missing" title="o">??</span>.'), "only skips the bare label on step one", labels);
  const later = html(deck("", frame("\\begin{lemma}<only@2->\\label<2>{a}Solo\\end{lemma}Ref: \\ref{a}.") +
    frame("\\begin{lemma}\\label<3>{b}Second\\end{lemma}Ref: \\ref{b}.") + frame("\\begin{lemma}<2->\\label{c}Third\\end{lemma}Ref: \\ref{c}.")));
  check(later.includes('data-steps="3"') && later.replace(/<[^>]+>/g, "") === "LemmaSoloRef: 1.LemmaSecondRef: 2.LemmaThirdRef: 3.", "explicit label on only, label creates a step, covered bare label", later);
  const add = html(deck("", frame("\\setcounter{theorem}{3}\\begin{lemma}\\label{a}Four\\end{lemma}\\addtocounter{theorem}{2}\\begin{lemma}\\label{b}Seven\\end{lemma}Refs: \\ref{a}, \\ref{b}.")));
  check(add.replace(/<[^>]+>/g, "").includes("Refs: 4, 7."), "add to the stepped theorem counter", add);
  const local = html(doc("[envcountsect]{beamer}", "", "\\section{One}" + frame("\\begin{lemma}\\label{a}One.\\end{lemma}\\begin{fact}\\label{b}Two.\\end{fact}") +
    "\\section{Two}" + frame("\\begin{theorem}\\label{c}Three.\\end{theorem}Refs: \\ref{a}, \\ref{b}, \\ref{c}.")));
  check(local.replace(/<[^>]+>/g, "").includes("Refs: 1.1, 1.2, 2.1."), "envcountsect: counter resets at the section", local);
  const off = doc("[notheorems]{beamer}", "", frame("\\begin{theorem}Text.\\end{theorem}"));
  check(off.problems.some((p) => p.kind === "environment" && p.name === "theorem"), "notheorems: no predefined theorem", off.problems);
  const articleNote = html(doc("{article}", "\\usepackage{amsthm}" + pre, "\\section{One}\\begin{proposition}First\\end{proposition}\\begin{proposition}[Main\\label{n}]\\label{b}Second\\end{proposition}Refs: \\ref{n}, \\ref{b}."));
  check(articleNote.replace(/<[^>]+>/g, "").includes("Proposition 2 (Main). SecondRefs: 2, 2."), "article: numbered note target", articleNote);
  const article = html(doc("{article}", "\\usepackage{amsthm}\n" + pre, "\\begin{proposition}[Test]Text.\\end{proposition}\\begin{proof}Done.\\end{proof}"));
  check(!article.includes("bblock") && article.replace(/<[^>]+>/g, "").includes("Proposition 1 (Test). Text.Proof. Done."), "article: ordinary numbered theorem and proof", article);
}

// ---- columns: the [T] option consumed, and beamer's short form \column{width}
{
  const r = deck("", "\\begin{frame}{F}\\begin{columns}[T]\n\\column{0.5\\textwidth} Left words.\n\\column{0.4\\textwidth} Right words.\n\\end{columns}\\end{frame}");
  const h = html(r);
  check(!h.includes("[T]") && !/class="unk"/.test(h) && !r.problems.some((p) => p.name === "column"), "columns: [T] read, not printed; \\column known", { h: h.slice(0, 400), p: r.problems });
  check(/class="bcols"><div class="minipage col-T"/.test(h), "columns [T]: tops aligned", h.slice(0, 300));
  check(/<div class="minipage col-T" style="width:50\.00%"><div class="p">Left words\.<\/div><\/div><div class="minipage col-T" style="width:40\.00%"><div class="p">Right words\.<\/div>/.test(h), "\\column{w}: each column its share of the width, its text to the next \\column", h.slice(0, 500));
  const c = html(deck("", "\\begin{frame}{F}\\begin{columns}\\column{0.5\\textwidth}A\\column{0.5\\textwidth}B\\end{columns}\\end{frame}"));
  check(/class="minipage col-c"/.test(c), "columns without an option: middles aligned, beamer's default [c]", c.slice(0, 300));
}

// ---- the review's cases (round 1): the class's [t]; options' order; t (baselines) and T (tops); a column's own [pos]
{
  const sec = (h) => h.slice(h.indexOf("<section"), h.indexOf("</section>"));
  const rowAl = (cls, o, body = "\\column{.4\\textwidth}A\\column{.4\\textwidth}B") => (/class="bcols[^>]*><div class="minipage col-([tTbc])"/.exec(html(new Engine({}).update("\\documentclass" + cls + "{beamer}\n\\begin{document}\n\\begin{frame}{F}\\begin{columns}" + o + body + "\\end{columns}\\end{frame}\n\\end{document}\n", {}))) ?? [])[1];
  check(rowAl("[t]", "") === "t", "the class's [t]: an optionless columns' first baselines aligned", rowAl("[t]", ""));
  check(rowAl("", "[t]") === "t" && rowAl("", "[T]") === "T" && rowAl("", "[b]") === "b" && rowAl("", "[c]") === "c", "[t] first baselines, [T] tops, [b] last baselines, [c] middles", [rowAl("", "[t]"), rowAl("", "[T]"), rowAl("", "[b]")]);
  check(rowAl("", "[b,t]") === "t" && rowAl("", "[t,b]") === "b" && rowAl("", "[t,c]") === "c", "the last alignment option wins", [rowAl("", "[b,t]"), rowAl("", "[t,b]"), rowAl("", "[t,c]")]);
  check(rowAl("", "<2->[T]") === "T", "an overlay spec before the options: [T] still read", rowAl("", "<2->[T]"));
  const pos = sec(html(deck("", "\\begin{frame}{F}\\begin{columns}[c]\\column[b]{.4\\textwidth}Alpha\\\\Again\\column[b]{.4\\textwidth}Beta\\end{columns}\\end{frame}")));
  const posEnv = sec(html(deck("", "\\begin{frame}{F}\\begin{columns}[c]\\begin{column}[b]{.4\\textwidth}Alpha\\end{column}\\begin{column}{.4\\textwidth}Beta\\end{column}\\end{columns}\\end{frame}")));
  check((pos.match(/class="minipage col-b"/g) ?? []).length === 2 && /class="minipage col-b"[^>]*>.*Alpha.*class="minipage col-c" style/.test(posEnv), "a column's [b]: its own alignment, the short form's and the environment's; none given, the row's", [pos, posEnv]);
}
// ---- widths as TeX reads them: \textwidth alone, a sign, a decimal comma
{
  const w = (x) => (/class="minipage[^"]*" style="width:([^";]+)/.exec(html(deck("", "\\begin{frame}{F}\\begin{columns}" + x + "\\end{columns}\\end{frame}"))) ?? [])[1];
  check(w("\\begin{column}{\\textwidth}\\centering Centered\\end{column}") === "100.00%" && w("\\column{\\textwidth}Wide") === "100.00%", "a column of \\textwidth: the full width, both forms", [w("\\begin{column}{\\textwidth}X\\end{column}"), w("\\column{\\textwidth}X")]);
  check(["+.4\\textwidth", "0,4\\textwidth", ".4\\textwidth", "0.4\\linewidth"].every((x) => w("\\column{" + x + "}A") === "40.00%"), "+.4, 0,4 and .4 \\textwidth: 40% each", ["+.4\\textwidth", "0,4\\textwidth"].map((x) => w("\\column{" + x + "}A")));
}
// ---- a short-form column a group: its \bfseries, \color and \renewcommand not the next column's
{
  const h = html(deck("\\newcommand\\thing{Outer}\n", "\\begin{frame}{F}\\begin{columns}\\column{.4\\textwidth}\\bfseries\\color{red}Alpha \\renewcommand\\thing{Inner}\\thing\\column{.4\\textwidth}Beta \\thing\\end{columns}\\end{frame}"));
  const second = h.slice(h.lastIndexOf('class="minipage'));
  check(/Inner/.test(h) && /Beta Outer/.test(second) && !/class="b"|color:/.test(second.slice(0, second.indexOf("</div></div>"))), "the next column: not bold, not red, \\thing its own again", second.slice(0, 300));
}
// ---- an overlay on a column: its content from that step, its room kept; nothing printed of the spec
{
  for (const body of ["\\column<2->{.4\\textwidth}Alpha\\column{.4\\textwidth}Beta", "\\begin{column}<2->{.4\\textwidth}Alpha\\end{column}\\begin{column}{.4\\textwidth}Beta\\end{column}"]) {
    const h = html(deck("", "\\begin{frame}{F}\\begin{columns}" + body + "\\end{columns}\\end{frame}"));
    check(/data-steps="2"/.test(h) && /class="minipage col-c" style="width:40\.00%"><div class="ov" data-ov="2-" data-ovm="uncover"><div class="p">Alpha/.test(h) && !h.includes("2-&gt;"), "a column's <2->: Alpha uncovered on step 2, in its column", h.slice(h.indexOf("data-steps"), h.indexOf("bcols") + 400));
  }
}

// ---- the review's cases (round 2): a named length's column; a column overlay keeps \centering; overlay actions; a
// [t] column beside a [b] row shares its baseline (inline blocks: [t] its first line's, [b] its last line's)
{
  const w = (pre, x) => (/class="minipage[^"]*" style="width:([^";]+)/.exec(html(deck(pre, "\\begin{frame}{F}\\begin{columns}" + x + "\\end{columns}\\end{frame}"))) ?? [])[1];
  check(w("\\newlength{\\w}\\setlength{\\w}{\\textwidth}\n", "\\begin{column}{\\w}\\centering Centered\\end{column}") === "100.00%" && w("", "\\column{--,4\\textwidth}A") === "40.00%", "a named length's column: full width, as base; repeated signs read", [w("\\newlength{\\w}\\setlength{\\w}{\\textwidth}\n", "\\begin{column}{\\w}X\\end{column}"), w("", "\\column{--,4\\textwidth}A")]);
  const c = html(deck("", "\\begin{frame}{F}\\begin{columns}\\column<2->{.4\\textwidth}\\centering Alpha\\\\Again\\column{.4\\textwidth}Beta\\end{columns}\\end{frame}"));
  check(/<div class="ov" data-ov="2-" data-ovm="uncover"><div class="p al-c">Alpha/.test(c), "a column's overlay: its \\centering still centres", c.slice(c.indexOf("bcols"), c.indexOf("bcols") + 300));
  const al = html(deck("", "\\begin{frame}{F}\\begin{columns}\\column<alert@2>{.4\\textwidth}Alpha\\column{.4\\textwidth}Beta\\end{columns}\\end{frame}"));
  const on = html(deck("", "\\begin{frame}{F}\\begin{columns}\\column<only@2->{.4\\textwidth}Alpha\\column{.4\\textwidth}Beta\\end{columns}\\end{frame}"));
  check(!/data-ov/.test(al.slice(al.indexOf("bcols"))) && /class="minipage col-c ov" data-ov="2-" data-ovm="only"/.test(on), "alert@2: shown on every step; only@2-: the column and its room on step 2 on", [al.slice(al.indexOf("bcols"), al.indexOf("bcols") + 200), on.slice(on.indexOf("bcols"), on.indexOf("bcols") + 200)]);
  const m = html(deck("", "\\begin{frame}{F}\\begin{columns}[b]\\column{.4\\textwidth}Alpha\\\\Again\\column[t]{.4\\textwidth}Beta\\end{columns}\\end{frame}"));
  check(/class="minipage col-b"[^>]*>.*Again.*class="minipage col-t"/.test(m), "a [t] column in a [b] row: its own class, one line of inline blocks", m.slice(m.indexOf("bcols"), m.indexOf("bcols") + 300));
}

// ---- a row's overlay and its width (pdfLaTeX's pages: <2-> hides the row on step 1, its room kept; only@2 takes no room)
{
  const two = "\\column{.3\\textwidth}Alpha\\column{.3\\textwidth}Beta";
  const row = (o, body = two, after = "") => html(deck("", "\\begin{frame}{F}\\begin{columns}" + o + body + "\\end{columns}" + after + "\\end{frame}"));
  const at = (h) => h.slice(h.indexOf('class="bcols'), h.indexOf('class="bcols') + 420);
  for (const [o, ov] of [["<2->[T]", 'data-ov="2-" data-ovm="uncover"'], ["[T]<2->", 'data-ov="2-" data-ovm="uncover"'], ["<only@2>[T]", 'data-ov="2" data-ovm="only"']]) {
    const h = row(o);
    check(h.includes('data-steps="2"') && h.includes('class="bcols ov" ' + ov + '><div class="minipage col-T"') && !h.includes("&gt;"), "columns" + o + ": the row's own step", at(h));
  }
  const plus = row("<+->[T]", two, "\\uncover<+->{After}");
  check(plus.includes('class="bcols ov" data-ov="1-"') && plus.includes('data-ov="2-" data-ovm="uncover">After'), "columns<+->: one step, the next + the next", plus.slice(plus.indexOf("bcols")));
  check(!row("<alert@2>").includes('class="bcols ov"'), "columns<alert@2>: the row on every step", at(row("<alert@2>")));
  // (the row's width, its columns' shares of it; a length a share of the slide's width: 2 cm of 16:9's 140 mm of text)
  const wid = (o, body) => [...row(o, body).matchAll(/class="(bcols|minipage)[^"]*"(?: style="width:([\d.]+(?:%|cqw|pt)))?/g)].map((x) => (x[1] === "bcols" ? "row" : "") + (x[2] ?? "")).join(" ");
  const cm = (a, b) => "\\begin{column}{" + a + "}A\\end{column}\\begin{column}{" + b + "}B\\end{column}";
  const is = (o, body, want, what) => check(wid(o, body) === want, what, [wid(o, body), want]);
  is("[onlytextwidth]", two, "row100.000% 30.000% 30.000%", "onlytextwidth: the text's width");
  is("[T,totalwidth=.8\\textwidth]", two, "row80.000% 37.500% 37.500%", "totalwidth: a share of the text's width");
  is("[totalwidth=1.1\\textwidth]", two, "row110.000% 27.273% 27.273%", "totalwidth: past the text's width");
  is("[totalwidth=5cm]", cm("2cm", "2cm"), "row33.809cqw 13.523cqw 13.523cqw", "totalwidth: a length, the columns' too, in proportion at any size");
  is("[onlytextwidth,totalwidth=.8\\textwidth]", two, "row80.000% 37.500% 37.500%", "the last of the two wins: totalwidth");
  is("[totalwidth=.8\\textwidth,onlytextwidth]", two, "row100.000% 30.000% 30.000%", "the last of the two wins: onlytextwidth");
  is("[onlytextwidth]", cm("6em", "8em"), "row100.000% 15.613cqw 20.818cqw", "columns in em: a share too, of the type size (Computer Modern Sans at 11pt)");
  is("[T]", cm("2cm", ".3\\textwidth"), "row 13.523cqw 30.00%", "no width given: a length a share of the slide too");
  // (a row in a row: a length is the same share of the slide; each row's own width, the outer's kept after it)
  for (const [x, y] of [["\\begin{column}{.5\\textwidth}", "\\end{column}\\begin{column}{.4\\textwidth}Z\\end{column}"], ["\\column{.5\\textwidth}", "\\column{.4\\textwidth}Z"]]) {
    is("[onlytextwidth]", x + "\\begin{columns}[totalwidth=.8\\textwidth]" + cm("1.4cm", ".3\\textwidth") + "\\end{columns}" + y, "row100.000% 50.000% row80.000% 9.466cqw 37.500% 40.000%", "a row in a row, both with a width");
    is("", x + "\\begin{columns}[onlytextwidth]" + cm("1.4cm", ".3\\textwidth") + "\\end{columns}" + y, "row 50.00% row100.000% 9.466cqw 30.000% 40.00%", "a row with a width in one without");
    is("[onlytextwidth]", x + "\\begin{columns}" + cm("1.4cm", ".3\\textwidth") + "\\end{columns}" + y, "row100.000% 50.000% row 9.466cqw 30.00% 40.000%", "a row without a width in one with");
  }
  // (a row with a length: its columns' parts are of what the row is in, a minipage or a column, one of no width too)
  const widths = (x) => [...html(deck("", x)).matchAll(/style="width:([\d.]+(?:%|cqw|pt))/g)].map((m) => m[1]).join(" ");
  const inner = (x) => widths("\\begin{frame}" + x + "\\end{frame}");
  const of5 = "\\begin{columns}[totalwidth=5cm]" + cm(".4\\textwidth", "1cm") + "\\end{columns}", mini = (x) => "\\begin{minipage}{.5\\textwidth}" + x + "\\end{minipage}";
  const same = (x, want, what) => check(inner(x) === want, what, [inner(x), want]);
  same(of5, "33.809cqw 37.866cqw 6.762cqw", "a part of the text in a row with a length");
  same(mini(of5), "50.00% 33.809cqw 18.933cqw 6.762cqw", "a part of a minipage");
  same("\\begin{columns}\\column{.5\\textwidth}" + mini(of5) + "\\end{columns}", "50.00% 50.00% 33.809cqw 9.466cqw 6.762cqw", "a part of a minipage in a column");
  same("\\begin{columns}[onlytextwidth]\\column{0pt}" + of5 + "\\end{columns}", "100.000% 0.000cqw 33.809cqw 0.000cqw 6.762cqw", "a part of a column of no width");
  // (outside a frame there is no slide to be a share of: a share of what the row is in)
  const out = (x, want, what) => check(widths(x + "\\begin{frame}F\\end{frame}") === want, what, [widths(x + "\\begin{frame}F\\end{frame}"), want]);
  out(of5, "35.714% 112.000% 20.000%", "outside a frame: a length a share of the text");
  out("\\begin{columns}[onlytextwidth]\\column{0pt}" + of5 + "\\end{columns}", "100.000% 0.251% 14226.400% 0.703% 20.000%", "outside a frame, in a column of no width: 1pt, so that a part of it is one");
  out("\\begin{columns}[totalwidth=0pt]" + cm(".25\\textwidth", "3cm") + "\\end{columns}", "0.251% 9958.480% 8535.840%", "outside a frame, a row of no width: its columns beside each other");
  // (where the second column begins, as a share of the text's width, against pdfLaTeX's: the row's width less the column's)
  const at2 = (opt, x, want) => {
    const h = html(new Engine({}).update("\\documentclass[" + opt + "]{beamer}\n\\begin{document}\n\\begin{frame}" + x + "\\end{frame}\\end{document}"));
    const text = 100 - 2.2 * +/--sfs:([\d.]+)/.exec(h)[1], ws = [...h.matchAll(/style="width:([\d.]+)(%|cqw)/g)], [b, , r, m] = ws.reverse();
    const of = (w, around) => w ? w[1] / (w[2] === "%" ? 100 / around : text) : 1, line = of(m, 1), wide = of(r, line), got = wide - of(b, wide);
    check(Math.abs(got - want) < 0.002, "the second column where pdfLaTeX has it: [" + opt + "] " + x, [got.toFixed(4), want, ws.map((w) => w[1] + w[2])]);
  };
  const cols = (o, a, b) => "\\begin{columns}[" + o + "]\\column{" + a + "}A\\column{" + b + "}B\\end{columns}", inMini = (w, x) => "\\begin{minipage}{" + w + "}" + x + "\\end{minipage}";
  for (const [opt, x, want] of [
    ["", cols("onlytextwidth", ".3\\textheight", ".7\\textwidth"), 0.3],
    ["aspectratio=1610", cols("onlytextwidth", ".3\\textheight", ".2\\paperheight"), 0.8571],
    ["", inMini(".6\\textwidth", cols("totalwidth=1.2\\textwidth", ".15\\textwidth", "1.05\\textwidth")), 0.09],
    ["", inMini("8cm", cols("onlytextwidth", "2cm", "3cm")), 0.463],
    ["", inMini("8cm", cols("totalwidth=.7\\paperwidth", ".3\\textwidth", "2cm")), 0.6444],
    ["", "\\small" + inMini("20em", cols("onlytextwidth", "5em", "5em")), 0.4881],
    ["", cols("totalwidth=.7\\paperwidth", ".3\\textwidth", ".3\\textwidth"), 0.5296],
    ["", cols("totalwidth=.8\\textheight", "1cm", "1cm"), 0.6081],
    ["", cols("totalwidth=8 CM", "2 CM", "2 CM"), 0.5556],
    ["", cols("totalwidth=.5\\paperheight", "1 true cm", "500000sp"), 0.4196],
    ["", cols("totalwidth=100bp", "2pc", "20dd"), 0.257],
    ["aspectratio=169", "\\Large" + cols("onlytextwidth", "8em", "12em"), 0.5752],
    ["8pt", "\\tiny" + cols("totalwidth=.9\\textwidth", "2em", "3em"), 0.8481],
    ["12pt", "\\Large" + cols("totalwidth=.9\\textwidth", "2em", "3em"), 0.7413],
    ["20pt", cols("totalwidth=.9\\textwidth", "2em", "3em"), 0.7096],
  ]) at2(opt, x, want);
  // (a fixed-width minipage outside a frame, and in an article the same worker renders after a talk: its width as written)
  const eng = new Engine({}), mini8 = "\\begin{minipage}{8cm}Alpha\\end{minipage}", doc = (cls, x) => /va-c" style="width:([^";]+)/.exec(html(eng.update("\\documentclass{" + cls + "}\n\\begin{document}\n" + x + "\n\\end{document}")))?.[1];
  const minis = [doc("beamer", "\\begin{frame}" + mini8 + "\\end{frame}"), doc("beamer", mini8 + "\\begin{frame}F\\end{frame}"), doc("article", mini8)];
  check(minis.join(" ") === "69.133cqw 227.62pt 227.62pt", "a minipage of 8cm: a share of the slide in a frame only", minis);
  // (the document's own lengths and sums, the lengths' code's: pdfLaTeX's \linewidth in each, in points, of the 307.29 of a 4:3
  //  slide's text, which is 93.332cqw; in an \fbox, as wide as its text, no %)
  for (const [x, ...pts] of [
    [inMini("\\w", "A"), 113.811], [inMini("\\textwidth-2cm", "A"), 250.384], [inMini("\\w", inMini("\\dimexpr\\linewidth-1cm\\relax", "A")), 113.811, 85.358],
    ["\\fbox{" + inMini(".5\\linewidth", "A") + "}", 153.645], [cols("totalwidth=\\dimexpr\\textwidth-2cm\\relax", ".5\\textwidth", "2cm"), 250.384, 153.645, 56.906],
    [cols("onlytextwidth", "0.5\\paperwidth-1cm", "0.5\\paperwidth-1cm"), 153.645, 153.645], [inMini("\\dimexpr.3\\paperheight-2mm\\relax", "A"), 76.257], [inMini("\\p-1cm", "A"), 80.803],
    [inMini(".5\\paperwidth", inMini("\\dimexpr\\linewidth-5mm\\relax", "A")), 182.098, 167.872], [inMini("2cm\\relax", "A"), 56.906], [inMini(".5\\textwidth-1cm\\relax", "A"), 125.192],
  ]) {
    const got = [...html(new Engine({}).update("\\documentclass{beamer}\n\\usepackage{calc}\\newlength{\\w}\\setlength{\\w}{4cm}\\newlength{\\p}\\setlength{\\p}{.3\\paperwidth}\n\\begin{document}\n\\begin{frame}" + x + "\\end{frame}\\end{document}")).matchAll(/style="width:([\d.]+)cqw/g)].map((m) => m[1] / 93.332 * 307.29);
    check(got.length === pts.length && got.every((g, i) => Math.abs(g - pts[i]) < 0.1), "a length of the document's or a sum, as wide as pdfLaTeX has it: " + x, [got, pts]);
  }
  // (a table's columns on a slide, in a document with lengths of its own: 0.3 of a 16:9 slide's 398.34pt and 12pt of padding are 33.01% of it, as pdfLaTeX's; the X column the rest)
  const tab = [...html(deck("\\usepackage{tabularx}\\newlength{\\w}\n", "\\begin{frame}\\begin{tabularx}{\\linewidth}{|p{.3\\linewidth}|X|}A&B\\end{tabularx}\\end{frame}")).matchAll(/[";]width:([\d.]+)%/g)].map((m) => m[1]).join(" ");
  check(tab === "100.00 33.01 66.99", "a table's columns: parts of the slide's text", tab);
  const sp = row("[onlytextwidth]", "\\column<only@2>{.3\\textwidth}Alpha\\column{.3\\textwidth}Beta");
  check(/class="bcols spread" style="width:100\.000%"><span style="font-size:0"> <\/span><div class="minipage col-c ov"[^>]*>.*?<\/div><\/div><span style="font-size:0"> <\/span><div class="minipage col-c"/.test(sp), "a space of no width before each column", at(sp));
  const cent = html(deck("", "\\begin{frame}{F}\\centering\\begin{columns}[onlytextwidth]" + two + "\\end{columns}\\end{frame}"));
  check(cent.includes('class="bcols spread"') && cent.includes('<div class="p">Alpha'), "an outer \\centering: not the columns'", at(cent));
  check(row("[T]").includes('class="bcols"><div') && !row("[T]").includes("font-size:0"), "no width given: the row as it was", at(row("[T]")));
}

// ---- a \cite in the title's math, the bibliography on a later frame: its number in each frame's footer (#3607)
{
  const h = html(deck("\\usetheme{Madrid}\\title{On $x\\cite{tr}$}\n", "\\begin{frame}Hello\\end{frame}\n\\begin{frame}\\begin{thebibliography}{9}\\bibitem{tr} T.\\end{thebibliography}\\end{frame}"));
  const shown = h.replace(/<span class="katex-mathml">[\s\S]*?<\/span>(?=<span class="katex-html")/g, "").replace(/<[^>]+>/g, "").replace(/\s+/g, "");
  check((shown.match(/Onx\[1\]/g) || []).length >= 2 && !shown.includes("[?]"), "a math \\cite in the title: [1] in the footers", shown.slice(0, 300));
}

// ---- the footline prints the fields as they are at its frame's end, a \today given anew and a \date between two frames
//      too, and a \date without a [short] form drops the last one's: pdflatex's pages, Madrid's "A  T  Red  1 / 2"
{
  const TA = "\\usetheme{Madrid}\\title{T}\\author{A}", text = (pre, body) => html(deck(TA + pre, body)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const f = (x) => "\\begin{frame}" + x + "\\end{frame}", blue = "\\renewcommand{\\today}{Blue}", two = "T A Red A T Red 1 / 2 T A Blue A T Blue 2 / 2";
  for (const [pre, body, want] of [
    ["\\renewcommand{\\today}{Red}", f("\\titlepage") + blue + f("\\titlepage"), two],
    ["\\renewcommand{\\today}{Red}", f("\\maketitle") + blue + f("\\maketitle"), two],
    ["\\date[S1]{May}", f("X") + "\\date{June}" + f("Y") + "\\title{N}\\maketitle", "X A T S1 1 / 3 Y A T June 2 / 3 N A June A N June 3 / 3"],
  ]) { const g = text(pre, body); check(g === want, "a frame's own fields in its footline", [want, g]); }
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks}:\n  ${fails.join("\n  ")}` : `ok: a beamer deck's features, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
