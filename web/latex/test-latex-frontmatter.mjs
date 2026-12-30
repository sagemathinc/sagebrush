// ci: checks.3 order=160 runner=bun
// Journal classes' front matter (engine/frontmatter.mjs, a lazy chunk): the title block as revtex4-2, aastex701 and
// elsarticle print it, each row a minimal synthetic document whose expected text was read from TeX Live 2023's output
// (pdftotext) of the same document: these classes are LPPL, so their output and documentation only, never their source.
// Each row failed before the chunk: the article's title block kept only the last \author, and \affiliation, \ead,
// \corref, \cortext, \sep, keyword and acknowledgments were unknown.
//   bun web/latex/test-latex-frontmatter.mjs
import katex from "katex";
import { setKatex, installTables, installLengths, installFrontmatter, installNatbib, installJournals, installSageShow } from "./engine/render.mjs";
installTables(await import("./engine/tables.mjs"));
installLengths(await import("./engine/lengths.mjs"));
installSageShow(await import("./engine/sageshow.mjs"));
import { Engine, declaresFrontmatter } from "./engine/pipeline.mjs";
import * as natbibCode from "./engine/natbib.mjs";
import * as journalsCode from "./engine/journals.mjs";
import * as frontmatterCode from "./engine/frontmatter.mjs";

setKatex(katex.renderToString, katex.__renderToHTMLTree);
const results = [];
const check = (name, ok, detail) => { results.push([name, !!ok]); if (!ok) console.log("FAIL", name, JSON.stringify(detail)?.slice(0, 900)); };
const html = (doc, e = new Engine()) => e.update(doc).chunks.join("");
// (the text as a reader sees it, tags dropped, spaces folded)
const text = (h) => h.replace(/<sup>/g, " ^").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const doc = (cls, front, body = "Body.") => `\\documentclass${cls}\n\\begin{document}\n${front}\n${body}\n\\end{document}\n`;

const REV = doc("[aps,prb]{revtex4-2}", "\\title{A Sample Title}\n\\author{Alice One}\n\\author{Bob Two}\n\\affiliation{First Institute, Some City}\n\\author{Carol Three}\n\\affiliation{Second Lab, Other Town}\n\\affiliation{Third Place, Far Away}\n\\email{carol@example.org}\n\\date{December 18, 2026}\n\\begin{abstract}\nShort abstract text here.\n\\end{abstract}\n\\maketitle",
  "\\section{Intro}\nBody text.\n\\begin{acknowledgments}\nWe thank the reviewers.\n\\end{acknowledgments}");
const AAS = doc("{aastex701}", "\\title{A Sample Title}\n\\author[0000-0000-0000-0001]{Alice One}\n\\affiliation{First Institute, Some City}\n\\email{alice@example.org}\n\\author{Bob Two}\n\\email{bob@example.org}\n\\affiliation{First Institute, Some City}\n\\affiliation{Second Lab, Other Town}\n\\correspondingauthor{Alice One}\n\\begin{abstract}\nShort abstract text here.\n\\end{abstract}\n\\keywords{Stars (1) --- Galaxies (2)}",
  "\\section{Intro}\nBody text.\n\\begin{acknowledgments}\nWe thank the reviewers.\n\\end{acknowledgments}");
const ELS = doc("[preprint]{elsarticle}", "\\begin{frontmatter}\n\\title{A Sample Title}\n\\author[inst1]{Alice One\\corref{cor1}}\n\\ead{alice@example.org}\n\\cortext[cor1]{Corresponding author}\n\\author[inst1,inst2]{Bob Two}\n\\affiliation[inst1]{organization={First Institute},city={Some City},country={Nowhere}}\n\\address[inst2]{Second Lab, Other Town}\n\\begin{abstract}\nShort abstract text here.\n\\end{abstract}\n\\begin{keyword}\nalpha \\sep beta \\sep gamma\n\\end{keyword}\n\\end{frontmatter}", "\\section{Intro}\nBody text.");
// (an article using the journal classes' commands and environments: unknown to the article, here and in TeX alike)
const ART2 = doc("{article}", "\\title{T}\\author{A\\corref{c1}}\\ead{a@x.org}\\cortext[c1]{Note}\\affiliation[k]{Place}\\altaffiliation{Else}\\correspondingauthor{A}\\email{e}\\keywords{K1}\n\\maketitle\n\\begin{frontmatter}F\\end{frontmatter}\n\\begin{keyword}x \\sep y\\end{keyword}\n\\begin{acknowledgments}Thanks.\\end{acknowledgments}");
const ART = doc("{article}", "\\title{T}\\author{A}\\author{B}\\date{D}\n\\begin{abstract}Abs.\\end{abstract}\n\\maketitle\n\\begin{acknowledgments}X\\end{acknowledgments}");

// ---- before the chunk: a journal class asks for it; an article doesn't; the text declares it for the preload
{
  const r = new Engine().update(REV), a = new Engine().update(ART);
  check("before install: a revtex document needs the front matter chunk, an article doesn't", r.needFrontmatter === true && !a.needFrontmatter, { rev: r.needFrontmatter, art: a.needFrontmatter });
  check("before install: unchanged, the article's title block (only the last author) and \\affiliation unknown", r.problems.some((p) => p.kind === "command" && p.name === "affiliation"), r.problems);
  check("the preload sees the class in the text, with options and spaces", declaresFrontmatter("\\documentclass[aps, prl]{ revtex4-2 }") && declaresFrontmatter("\\documentclass{aastex631}") && declaresFrontmatter("\\documentclass[conference]{IEEEtran}") && declaresFrontmatter("\\documentclass[preprint,12pt]{elsarticle}") && !declaresFrontmatter("\\documentclass{article}") && !declaresFrontmatter("\\documentclass{revtex4}"), null);
}
const artBefore = html(ART), art2Before = html(ART2), art2Problems = JSON.stringify(new Engine().update(ART2).problems);
installFrontmatter(frontmatterCode);

// ---- revtex4-2 (each expected text from TeX's PDF of the same document)
const t1 = (cls, front) => text(html(doc(cls, front)));
{
  const t = text(html(REV));
  check("revtex: authors with the same affiliations together, 'A and B', their affiliation below", t.includes("A Sample Title Alice One and Bob Two First Institute, Some City Carol Three Second Lab, Other Town and Third Place, Far Away ^∗"), t);
  check("revtex: an email after an affiliation is a note marked on that affiliation", t.includes("Third Place, Far Away ^∗") && t.includes("∗ carol@example.org"), t);
  check("revtex: (Dated: ...) after the authors, then the abstract written before \\maketitle, inside the title block", /Far Away \^∗ \(Dated: December 18, 2026\) Short abstract text here\./.test(t), t);
  check("revtex: the acknowledgments' heading, ACKNOWLEDGMENTS (prb)", t.includes("ACKNOWLEDGMENTS We thank the reviewers."), t);
  const prl = text(html(REV.replace("[aps,prb]", "[aps,prl]")));
  check("revtex: Physical Review Letters' acknowledgments have no heading", !prl.includes("ACKNOWLEDGMENTS") && prl.includes("We thank the reviewers."), prl);
  const sup = text(html(REV.replace("[aps,prb]", "[aps,prb,superscriptaddress]")));
  check("revtex superscriptaddress: 'A,1 B,1 and C2, 3', then the affiliations numbered", sup.includes("Alice One, ^1 Bob Two, ^1 and Carol Three ^2, 3 ^1 First Institute, Some City ^2 Second Lab, Other Town ^3 Third Place, Far Away ^∗"), sup);
  check("revtex: an empty \\date prints no (Dated: ...)", !text(html(REV.replace("\\date{December 18, 2026}", "\\date{}"))).includes("Dated"), null);
  check("revtex: no \\date, no (Dated: ...), as TeX's output", !text(html(REV.replace("\\date{December 18, 2026}\n", ""))).includes("Dated"), null);
  // (the review's documents: TeX 'A∗ and B†', 'X', '∗ N', '† E')
  const c4 = t1("[aps,prb]{revtex4-2}", "\\title{T}\\author{A}\\thanks{N}\\author{B}\\email{E}\\affiliation{X}\\maketitle");
  check("revtex: \\thanks and \\email marked on the authors they follow, no stray mark before the title", c4.startsWith("T A ^∗ and B ^† X ∗ N † E"), c4);
  const pc = t1("[aps,prb]{revtex4-2}", "\\providecommand{\\affiliation}[1]{}\\title{T}\\author{A}\\affiliation{X}\\maketitle");
  check("revtex: a \\providecommand of the class's \\affiliation is nothing", pc.startsWith("T A X"), pc);
  const jr = t1("[aps,prb]{revtex4-2}", "\\providecommand{\\prl}{PRL}\\title{T}\\author{A}\\maketitle \\prl, \\nat.");
  check("revtex: its journals, over a \\providecommand", jr.includes("Phys. Rev. Lett., Nature (London)."), jr);
  installJournals(journalsCode);
  const mn = t1("{mnras}", "A \\prl, \\apj, \\nat."), oth = t1("{IEEEtran}", "A \\prl.");
  check("mnras: its own journals, not revtex's list; another class has none", mn.includes("Phys. Rev. Lett., ApJ, Nature.") && oth.includes("\\prl"), [mn, oth]);
  // (elsarticle's title block at its front matter's end, its abstract typeset before it: longnamesfirst's first citation)
  installNatbib(natbibCode);
  const lnf = (abs) => t1("[authoryear,longnamesfirst]{elsarticle}", "\\begin{frontmatter}" + abs + "\\title{On \\citet{a}}\\author{A}\\address{X}\\end{frontmatter}See \\citet{a}.\\begin{thebibliography}{9}\\bibitem[Ann(2000)Ann and Al]{a} A.\\end{thebibliography}");
  const sq = (s) => s.replace(/\( /g, "(").replace(/ \)/g, ")");
  const l1 = lnf(""), l2 = lnf("\\begin{abstract}Abs \\citet{a}\\end{abstract}");
  check("elsarticle: longnamesfirst, the title's citation first", sq(l1).startsWith("On Ann and Al (2000) A X See Ann (2000)."), l1);
  check("elsarticle: longnamesfirst, the abstract's citation before the title's", sq(l2).startsWith("On Ann (2000) A X Abstract Abs Ann and Al (2000) See Ann (2000)."), l2);
  const oa = t1("{article}", "\\providecommand{\\affiliation}[1]{(#1)}\\affiliation{X}");
  check("an article's own \\affiliation is its own", oa.startsWith("(X)"), oa);
  const c5 = t1("[aps,prb]{revtex4-2}", "\\title{T}\\author{A}\\affiliation{X}\\altaffiliation{Y}\\maketitle");
  check("revtex: \\altaffiliation after an affiliation marks it, the note the place alone", c5.startsWith("T A X ^∗ ∗ Y"), c5);
  const c6 = t1("[aps,prb]{revtex4-2}", "\\title{T}\\author{A}\\email[Contact: ]{E}\\author{B}\\altaffiliation[Now at ]{Y}\\affiliation{X}\\maketitle");
  check("revtex: a note's [prefix] is kept", c6.includes("∗ Contact: E † Now at Y"), c6);
  const c7 = t1("[aps,prb]{revtex4-2}", "\\title{T}\\author{A}\\email{E}\\author{B}\\email{E}\\affiliation{X}\\maketitle");
  check("revtex: one note for one text, the same mark on both authors", c7.startsWith("T A ^∗ and B ^∗ X ∗ E Body"), c7);
  const c8 = t1("[aps,prb]{revtex4-2}", "\\title{T}\\author{Ada}\\affiliation{X}\\author{Bob}\\affiliation{Y}\\author{Cy}\\affiliation{X}\\maketitle");
  check("revtex: authors with the same affiliation join even apart, 'Ada and Cy / X / Bob / Y'", c8.startsWith("T Ada and Cy X Bob Y"), c8);
  const c9 = t1("[aps,superscriptaddress]{revtex4-2}", "\\title{T}\\maketitle");
  check("revtex: no authors, nothing printed for them", c9.startsWith("T Body") && !c9.includes("undefined"), c9);
  const c10 = t1("[aip,jcp]{revtex4-2}", "\\title{T}\\author{Ada}\\affiliation{X}\\author{Bob}\\affiliation{Y}\\maketitle");
  check("revtex AIP: numbered by default, 'Ada1 and Bob2', affiliations '1) X'", c10.startsWith("T Ada ^1 and Bob ^2 ^1) X ^2) Y"), c10);
  const c11 = t1("[aps,prb]{revtex4-2}", "\\title{T}\\author{A}\\affiliation{X}\\begin{abstract}Ab.\\end{abstract}\\keywords{Alpha}\\maketitle");
  check("revtex: \\keywords not printed without showkeys", !c11.includes("Alpha") && c11.includes("Ab."), c11);
  const grp = text(html(doc("[aps,prb]{revtex4-2}", "\\title{T}\n\\author{Alice One}\n\\email{a@x.org}\n\\author{Bob Two}\n\\affiliation{First Institute}\n\\maketitle", "Body.\n\\author{Dan Four}\n\\maketitle\nMore.")));
  // (the review's second round: TeX Live 2023's output)
  const d1 = t1("[aip,jcp]{revtex4-2}", "\\title{T}\\author{Ada}\\affiliation{X}\\author{Bob}\\affiliation{Y}\\begin{abstract}Ab.\\end{abstract}\\keywords{Alpha}\\maketitle");
  check("revtex AIP: \\keywords printed by default", d1.includes("Ab. Keywords: Alpha"), d1);
  const nsk = t1("[aip,jcp,noshowkeys]{revtex4-2}", "\\title{T}\\author{Ada}\\affiliation{X}\\keywords{Alpha}\\maketitle");
  check("revtex: noshowkeys hides keywords even in AIP's style", !nsk.includes("Alpha"), nsk);
  const rep2 = t1("[aps,prb]{revtex4-2}", "\\title{T}\\author{Ada}\\affiliation{X}\\email{E}\\author{Bob}\\affiliation{X}\\email{F}\\maketitle");
  check("revtex: an affiliation given again keeps its first notes only (TeX: '∗ E')", rep2.includes("∗ E") && !rep2.includes("E; F"), rep2);
  const d5 = t1("[aps,prb]{revtex4-2}", "\\title{T}\\thanks{Study}\\author{Ada}\\email{E}\\affiliation{X}\\maketitle");
  check("revtex: a \\thanks before any author is the title's, marked first", d5.startsWith("T ^∗ Ada ^† X ∗ Study † E"), d5);
  const b2 = t1("[aps,prb]{revtex4-2}", "\\title{T}\\author{Ada}\\affiliation{X}\\email{E}\\author{Bob}\\affiliation{X}\\email{E}\\maketitle");
  check("revtex: one affiliation's repeated note, one mark", b2.startsWith("T Ada and Bob X ^∗ ∗ E Body"), b2);
  const b3 = t1("[aps,prb]{revtex4-2}", "\\title{T}\\author{Ada}\\thanks{Lead}\\email{E}\\author{Bob}\\affiliation{X}\\maketitle");
  check("revtex: an author's notes are one note, 'Lead; E'", b3.startsWith("T Ada ^∗ and Bob X ∗ Lead; E"), b3);
  const b4 = t1("[aip,jcp]{revtex4-2}", "\\title{T}\\author{Ada}\\author{Bob}\\affiliation{X}\\maketitle");
  check("revtex AIP: one shared affiliation isn't numbered", b4.startsWith("T Ada and Bob X Body"), b4);
  const b5 = t1("[aip,jcp]{revtex4-2}", "\\title{T}\\author{Ada}\\email{a@example.org}\\affiliation{X}\\author{Bob}\\email{b@example.org}\\affiliation{Y}\\maketitle");
  check("revtex AIP: email marks a), b) after the numbers, 'Electronic mail:'", b5.includes("Ada ^1, a) and Bob ^2, b)") && b5.includes("a) Electronic mail: a@example.org b) Electronic mail: b@example.org"), b5);
  check("revtex: a second \\maketitle prints nothing (a supplement's authors aren't added)", !grp.includes("Dan Four") && grp.includes("Body. More."), grp);
}

// ---- aastex (7.0.1 locally; 6.3.1's email notes from the review's TeX Live 2023 output)
{
  const h = html(AAS), t = text(h);
  check("aastex: the authors with numbered affiliations, 'A1 and B1, 2'", t.includes("A Sample Title Alice One ^1 and Bob Two ^1, 2 ^1 First Institute, Some City ^2 Second Lab, Other Town"), t);
  check("aastex: the title block, ABSTRACT and Keywords printed before the first section", /Second Lab, Other Town ABSTRACT Short abstract text here\. Keywords: Stars \(1\) — Galaxies \(2\) Corresponding author: Alice One 1 Intro/.test(t), t);
  check("aastex 7: emails not printed", !t.includes("alice@example.org"), t);
  check("aastex: the acknowledgments' heading", t.includes("ACKNOWLEDGMENTS We thank the reviewers."), t);
  const two = html(AAS.replace("\\section{Intro}", "\\section{One}\nX.\n\\section{Intro}"));
  check("aastex: two sections, one title block, before the first", (two.match(/class="titleblock"/g) || []).length === 1 && two.indexOf("titleblock") < two.indexOf("One</h"), two.length);
  check("aastex: a \\maketitle too prints no second block", (html(AAS.replace("\\keywords{", "\\maketitle\n\\keywords{")).match(/class="titleblock"/g) || []).length === 1, null);
  const none = text(html(doc("{aastex631}", "\\title{T}\\author{A}\\affiliation{X}\\begin{abstract}Ab.\\end{abstract}", "Body.")));
  check("aastex: no section and no \\maketitle, nothing of the title or abstract printed, as TeX", none === "Body.", none);
  const e631 = text(html(doc("{aastex631}", "\\title{T}\\author{A}\\affiliation{X}\\email{E}\\correspondingauthor{A}\\begin{abstract}Ab.\\end{abstract}", "\\section{Intro}Body.")));
  check("aastex 6.3.1: the email is an unmarked note, with the corresponding author's", e631.includes("X ABSTRACT") && e631.includes(" E ") && !e631.includes("∗") && e631.includes("Corresponding author: A"), e631);
}

// ---- elsarticle
{
  const t = text(html(ELS));
  check("elsarticle: authors with lettered affiliations and the corresponding mark, 'Aa,∗, Ba,b'", t.includes("A Sample Title Alice One ^a,∗ , Bob Two ^a,b ^a First Institute, Some City, Nowhere ^b Second Lab, Other Town"), t);
  check("elsarticle: Abstract, then Keywords joined by \\sep, then the corresponding note and the email's", /Abstract Short abstract text here\. Keywords: alpha, beta, gamma ∗ Corresponding author Email address: alice@example\.org \(Alice One\)/.test(t), t);
  const f = (front) => text(html(doc("{elsarticle}", "\\begin{frontmatter}\\title{T}" + front + "\\end{frontmatter}")));
  const c12 = f("\\author[x]{A}\\affiliation[x]{organization={Group {A}, Division B},city={Town},country={Z}}");
  check("elsarticle: key=value values typeset whole, braces and commas inside them kept", c12.includes("Group A, Division B, Town, Z"), c12);
  check("elsarticle: a value's macros typeset, R\\&D", f("\\author[x]{A}\\affiliation[x]{organization={R\\&D},city={C}}").includes("R&D, C"), null);
  check("elsarticle: key=value values in the order written", f("\\author[x]{A}\\affiliation[x]{city={C},organization={A},country={Z}}").includes("C, A, Z"), null);
  const c14 = f("\\author{Ada}\\address{X}\\author{Bob}\\address{Y}");
  check("elsarticle: addresses without keys go with the authors before them, 'Ada / X / Bob / Y'", c14.startsWith("T Ada X Bob Y"), c14);
  const d2 = f("\\author{Ada}\\address{X}\\author{Bob}\\address{Y}\\author{Cy}\\address{X}");
  check("elsarticle without keys: the order written, an address again printed again", d2.startsWith("T Ada X Bob Y Cy X"), d2);
  const adj = f("\\author{Ada}\\address{X}\\author{Bob}\\address{X}\\author{Cy}\\address{Y}");
  check("elsarticle without keys: each author's own address printed, even when it reads the same as the last", adj.startsWith("T Ada X Bob X Cy Y"), adj);
  const d3 = f("\\author{Ada\\corref{c}}\\address{X}\\author{Bob}\\address{Y}\\cortext[c]{Contact}");
  check("elsarticle without keys: the corresponding mark on its author", d3.startsWith("T Ada ^∗ X Bob Y ∗ Contact"), d3);
  const b6 = f("\\author{Ada}\\ead{a@example.org}\\author{Bob}\\ead{b@example.org}\\address{X}");
  check("elsarticle: authors before one address together; several emails one note, 'Email addresses:'", b6.startsWith("T Ada, Bob X Email addresses: a@example.org (Ada), b@example.org (Bob)"), b6);
  const c16 = f("\\author[x]{A\\corref{u}}\\author[x]{B\\corref{v}}\\cortext[u]{N}\\cortext[v]{M}\\address[x]{X}");
  check("elsarticle: corresponding marks ∗ and ∗∗", c16.includes("A ^a,∗ , B ^a,∗∗") && c16.includes("∗ N ∗∗ M"), c16);
}

// ---- SageTeX: a title field's items are run only if the block that prints them is printed (as the core's title)
{
  const items = (d) => new Engine().update(d).sageItems.map((x) => x.err ?? "ok");
  const shown = items("\\documentclass{revtex4-2}\\usepackage{sagetex}\\begin{document}\\title{T \\sage{2+3}}\\author{A}\\maketitle Body \\sage{6*7}\\end{document}");
  check("SageTeX: an item in a printed title is shown and runs, the body's too", JSON.stringify(shown) === '["ok","ok"]', shown);
  const hidden = items("\\documentclass{revtex4-2}\\usepackage{sagetex}\\begin{document}\\title{T}\\author{A \\sage{2+3}} Body \\sage{6*7}\\end{document}");
  check("SageTeX: an item in an author never printed (no \\maketitle) is hidden, as before", hidden[0] === "hidden", hidden);
  const aasAbs = items("\\documentclass{aastex631}\\usepackage{sagetex}\\begin{document}\\title{T}\\author{A}\\affiliation{X}\\begin{abstract}Value \\sage{2+3}\\end{abstract} Body \\sage{6*7}\\end{document}");
  check("SageTeX: aastex's abstract never printed (no section, no \\maketitle): its item hidden", aasAbs[0] === "hidden", aasAbs);
  const aasShown = items("\\documentclass{aastex631}\\usepackage{sagetex}\\begin{document}\\title{T}\\author{A}\\affiliation{X}\\begin{abstract}Value \\sage{2+3}\\end{abstract}\\section{S} Body \\sage{6*7}\\end{document}");
  check("SageTeX: aastex's abstract printed with its block: its item runs", JSON.stringify(aasShown) === '["ok","ok"]', aasShown);
  const pre = items("\\documentclass{revtex4-2}\\usepackage{sagetex}\\begin{document}\\title{T}\\author{A}\\altaffiliation[Office \\sage{2+3}: ]{X} Body \\sage{6*7}\\end{document}");
  check("SageTeX: an item in a note's [prefix] never printed is hidden", pre[0] === "hidden", pre);
}

// ---- the preload: a commented-out \documentclass declares nothing
check("the preload ignores a commented-out \\documentclass", !declaresFrontmatter("% \\documentclass{revtex4-2}\n\\documentclass{article}") && declaresFrontmatter("\\documentclass{revtex4-2} % APS"), null);

// ---- an abstract these classes print only with the title block: its \sage is run only then
{
  const items = (cls, body) => new Engine().update(`\\documentclass{${cls}}\\usepackage{sagetex}\\begin{document}\\title{T}\\author{A}${body}\\end{document}`).sageItems.map((x) => x.err ?? "shown").join();
  const ABS = "\\begin{abstract}V \\sage{2+3}\\end{abstract}";
  for (const cls of ["revtex4-2", "elsarticle", "aastex701"]) {
    const got = [items(cls, ABS + " B \\sage{1}"), items(cls, ABS + "\\maketitle B \\sage{1}"), items(cls, "\\maketitle " + ABS + " B \\sage{1}")];
    check(cls + ": an abstract's code, not printed, before and after \\maketitle", got.join(" ") === "hidden,shown shown,shown shown,shown", got);
  }
  check("elsarticle: printed by the frontmatter environment", items("elsarticle", "\\begin{frontmatter}\\title{T}\\author{A}" + ABS + "\\end{frontmatter} B") === "shown", null);
}

// ---- IEEEtran's author blocks (issue #17903): each a line of its own in the modes that set the authors as a table, as
//      pdflatex prints them ("|" between lines, "||" between columns, "//" between rows); in a journal the class itself
//      runs them together. Each expected text is pdflatex's
{
  const R = String.raw, N = (n, a) => R`\IEEEauthorblockN{${n}}` + (a ? R`\IEEEauthorblockA{${a}}` : ""), one = N("Alice Ames", "North"), two = N("Alice Ames", R`North\\Oslo`) + R`\and` + N("Bob Bond", "South");
  const lb = (n, s) => R`\newcommand` + "{\\" + n + R`}{\end{@IEEEauthorhalign}\hfill\mbox{}${s}\begin{@IEEEauthorhalign}}`;
  // (@ a letter where these are read, else pdflatex reads \end{@IEEEauthorhalign} as another environment's end)
  const NL = R`\makeatletter` + lb("linebreakand", R`\par\mbox{}\hfill`) + lb("lbspace", R`\\\vspace{12mm}\hspace{4cm}`) + lb("lbopt", R`\\[12mm]`) + R`\makeatother` + "\n";
  const run = (opts, author, cls = "IEEEtran") => new Engine().update(R`\documentclass[${opts}]{${cls}}` + "\n" + NL + R`\begin{document}\title{T}\author{${author}}\maketitle` + "\nBody.\n" + R`\end{document}`);
  const text = (r) => { const h = /<div class="author">([\s\S]*?)<\/div>/.exec(r.chunks.join(""))?.[1] ?? ""; return h.replace(/(<\/span>)?<span style="[^"]*">(<span class="hsp"[^>]*><\/span>)?<span class="auth">/g, "//").replace(/<\/span><span class="auth">/g, "||").replace(/<span style="display:block[^>]*>/g, "|").replace(/<br>/g, "|").replace(/<[^>]*>/g, "").replace(/^\|/, "").replace(/(\|\||\/\/)\|/g, "$1"); };
  const mark = R`\IEEEauthorrefmark`, marks = N(R`A${mark}{1} B${mark}{2}${mark}{10}`, R`${mark}{1}North`) + R`\IEEEauthorblockA{${mark}{2}South}`, member = R`Alice, \IEEEmembership{Member}`;
  for (const [n, o, a, want] of [
    ["one", "conference", one, "Alice Ames|North"], ["two", "conference", two, "Alice Ames|North|Oslo||Bob Bond|South"],
    ["four", "conference", [1, 2, 3, 4].map((k) => N("A" + k, R`D${k}\\C${k}`)).join(R`\and `), "A1|D1|C1||A2|D2|C2||A3|D3|C3||A4|D4|C4"],
    ["linebreakand", "conference", N("Al", "One") + R`\and` + N("Bo", "Two") + R`\linebreakand` + N("Cy", "Three") + R`\and` + N("Di", "Four"), "Al|One||Bo|Two//Cy|Three||Di|Four"],
    ["linebreakand-vspace", "conference", N("Al", "One") + R`\lbspace` + N("Bo", "Two"), "Al|One//Bo|Two"],
    ["linebreakand-three", "conference", N("Al", "One") + R`\linebreakand` + N("Bo", "Two") + R`\lbopt` + N("Cy", "Three"), "Al|One//Bo|Two//Cy|Three"],
    ["transmag-list", "transmag", R`Al${mark}{1,2} Bo${mark}{01}`, "Al1,2 Bo01"], ["mark-5000", "conference", R`Al${mark}{5000}`, "Almmmmm"], ["mark-first-number", "conference", R`Al${mark}{1,2}`, "Al\u2217"],
    ["options", "10pt, conference, a4paper", two, "Alice Ames|North|Oslo||Bob Bond|South"], ["compsoc", "conference,compsoc", one, "Alice Ames|North"], ["transmag", "journal,transmag", N(R`Al${mark}{2}`, "One"), "Al2|One"], ["peerreviewca", "peerreviewca", one, "Alice Ames|North"],
    ["marks", "conference", marks, "A\u2217 B\u2020x|\u2217North|\u2020South"], ["member-conference", "conference", member, "Alice, "], ["member-peerreviewca", "conference,peerreviewca", N(R`Al\IEEEmembership{MM}`), "AlMM"], ["member-journal", "journal", member, "Alice, Member"],
    ["journal", "journal", one, "Alice AmesNorth"], ["no-option", "", one, "Alice AmesNorth"], ["peerreview", "conference,peerreview", one, "Alice AmesNorth"], ["technote", "conference,technote", one, "Alice AmesNorth"],
  ]) { const r = run(o, a), got = text(r), said = r.problems.filter((p) => p.kind === "command" || p.kind === "environment"); check("ieee-authors-" + n, got === want && !said.length, [got, said.map((p) => p.name)]); }
  // (the affiliation is smaller, the marks raised, a membership italic; \thanks's notes have no marks in this class)
  { const h = run("journal", R`Al${mark}{1}, \IEEEmembership{MM}\thanks{Note.}`).chunks.join(""), c = run("conference", one).chunks.join("");
    check("ieee-authors-style", /font-size:\.9em">North</.test(c) && h.includes("Al<sup>\u2217</sup>, <span class=\"it\">MM</span></span></div>") && h.includes('<div class="thanks"><div>Note.</div></div>'), [h, c]);
  }
  // (a row's own space, as pdflatex moves it: down 12mm, and from the left margin 4cm in; centered by the usual \hfill)
  { const h = (a) => run("conference", N("Al", "One") + a + N("Bo", "Two")).chunks.join(""), a = h(R`\lbspace`), b = h(R`\lbopt`), c = h(R`\linebreakand`);
    check("ieee-authors-row-space", a.includes('<span style="display:block;margin-top:34.14pt;text-align:left"><span class="hsp" style="width:113.81pt"></span><span class="auth">') && b.includes("margin-top:34.14pt;text-align:left") && c.includes('<span style="display:block"><span class="auth">'), [a, b, c]);
  }
  // (\IEEEoverridecommandlockouts keeps a conference's memberships and its title's notes)
  for (const [n, pre, want] of [["locked", "", false], ["open", R`\IEEEoverridecommandlockouts`, true]]) {
    const h = new Engine().update(R`\documentclass[conference]{IEEEtran}` + pre + R`\begin{document}\title{T}\author{Alice, \IEEEmembership{Member}\thanks{Note.}}\maketitle Body\end{document}`).chunks.join("");
    check("ieee-authors-lockouts-" + n, h.includes('Alice, <span class="it">Member</span>') === want && h.includes("Note.") === want && !h.includes("\u0001"), h);
  }
  // (another class doesn't have them: undefined there, said as before)
  { const said = run("", one, "article").problems.filter((p) => p.kind === "command").map((p) => p.name).join(); check("ieee-authors-article-unknown", said === "IEEEauthorblockN,IEEEauthorblockA", said); }
  // (the title's notes, as pdflatex: a \footnote in a title's field isn't printed, a \footnotemark there neither; the text's
  //  are numbered from 1; after \maketitle an override comes too late, and a membership is locked in the text too)
  { const D = (opt, pre, title, author, body) => new Engine().update(R`\documentclass[${opt}]{IEEEtran}` + pre + R`\begin{document}\title{${title}}\author{${author}}\maketitle ` + body + R`\end{document}`).chunks.join("").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    for (const [n, a, want] of [
      ["journal", ["journal", "", R`T\footnote{fa}`, R`Al\thanks{tb} Bo\footnotemark`, R`x\footnote{c}`], "T Al Bo x 1 tb 1 c"],
      ["conference", ["conference", "", R`T\footnote{fa}`, R`Al\thanks{tb}`, R`x\footnote{c}`], "T Al x 1 1 c"],
      ["open", ["conference", R`\IEEEoverridecommandlockouts`, R`T\footnote{fa}`, R`Al\thanks{tb}\IEEEmembership{M}`, R`x\footnote{c}`], "T Al M x 1 tb 1 c"],
      ["late", ["conference", "", "T", R`Alice, \IEEEmembership{Member}\thanks{First}`, R`\IEEEoverridecommandlockouts Body.`], "T Alice, Body."],
      ["text", ["conference", "", "T", "Alice", R`Alice, \IEEEmembership{Member}.`], "T Alice Alice, ."],
      // (a one-column title's \footnotes are printed, before the \thanks'; an author's not where the authors are a table)
      ...[["technote", "fa fb tb"], ["peerreview", "fa fb tb"], ["journal,onecolumn", "fa fb tb"], ["conference,technote", "fa fb tb"], ["technote,transmag", "fa fb tb"], ["peerreviewca", "fa tb"], ["peerreview,transmag", "fa tb"], ["transmag,onecolumn", "fa tb"], ["conference,onecolumn", "fa"], ["journal,draftcls", "tb"], ["transmag", "tb"]]
        .map(([o, w]) => ["one-" + o, [o, "", R`T\footnote{fa}`, R`Al\thanks{tb} Bo\footnote{fb}`, R`x\footnote{c}`], "T Al Bo x 1 " + w + " 1 c"]),
      // (a membership in a note or a title; both column options: two; the date's notes and one inside another are lost)
      ["member-note", ["conference,onecolumn", "", R`T\footnote{f\IEEEmembership{M}g}`, "Al", R`x\footnote{c}`], "T Al x 1 fg 1 c"],
      ["member-note-open", ["conference,onecolumn", R`\IEEEoverridecommandlockouts`, R`T\footnote{f\IEEEmembership{M}g}`, "Al", R`x\footnote{c}`], "T Al x 1 f M g 1 c"],
      ["member-title", ["conference", "", R`T\IEEEmembership{M}u`, "Al", R`x\footnote{c}`], "Tu Al x 1 1 c"],
      ["member-title-open", ["conference", R`\IEEEoverridecommandlockouts`, R`T\IEEEmembership{M}u`, "Al", R`x\footnote{c}`], "T M u Al x 1 1 c"],
      ["member-thanks-open", ["conference", R`\IEEEoverridecommandlockouts`, "T", R`Al\thanks{f\IEEEmembership{M}g}`, R`x\footnote{c}`], "T Al x 1 f M g 1 c"],
      ["both-columns", ["onecolumn,twocolumn", "", R`T\footnote{fa}`, R`Al\thanks{tb} Bo\footnote{fb}`, R`x\footnote{c}`], "T Al Bo x 1 tb 1 c"],
      ["technote-two", ["technote,twocolumn", "", R`T\footnote{fa}`, R`Al\thanks{tb} Bo\footnote{fb}`, R`x\footnote{c}`], "T Al Bo x 1 fa fb tb 1 c"],
      ["date", ["technote", R`\date{Da\footnote{fd}\thanks{td}}`, R`T\footnote{fa}`, R`Al\thanks{tb}`, R`x\footnote{c}`], "T Al x 1 fa tb 1 c"],
      ["nested", ["technote", "", R`T\footnote{fa\footnote{inner} rest}`, "Al", R`x\footnote{c}`], "T Al x 1 fa rest 1 c"],
    ]) { const got = D(...a); check("ieee-notes-" + n, got === want, [got, want]); }
    // (a \footnote in a box of the title's or an author's is lost, a \thanks isn't; the columns at \maketitle count, however
    //  given; a membership left out takes its notes with it, nested ones too; a title of a note alone, no author given. The
    //  texts pdflatex's, without their spaces: [name, options, preamble, before the title, title, author, text])
    for (const [n, opt, pre, before, title, author, want] of [
      ["box-mbox", "onecolumn", "", "", R`T\mbox{Q\footnote{Hid}}`, R`Al`, "TQAlx1"],
      ["box-tab", "onecolumn", "", "", R`\begin{tabular}{c}T\footnote{Hid}\end{tabular}`, R`Al`, "TAlx1"],
      ["box-sup", "onecolumn", "", "", R`T\textsuperscript{u\footnote{Hid}}`, R`Al`, "TuAlx1"],
      ["box-author", "onecolumn", "", "", R`T`, R`\mbox{Al\footnote{Hid}}`, "TAlx1"],
      ["box-raise", "onecolumn", "", "", R`T\raisebox{1pt}{u\footnote{Hid}}`, R`Al`, "TuAlx1"],
      ["bold", "onecolumn", "", "", R`\textbf{T\footnote{Bo}} {\Large U\footnote{Gr}}`, R`Al`, "TUAlx1BoGr"],
      ["href", "onecolumn", R`\usepackage{hyperref}`, "", R`\href{http://a.b}{T\footnote{Li}}`, R`Al`, "TAlx1Li"],
      ["boxthanks", "onecolumn", "", "", R`T\mbox{Q\thanks{Th}}`, R`Al`, "TQAlx1Th"],
      ["two-body", "onecolumn", "", R`\twocolumn`, R`T\footnote{TF}`, R`Al`, "TAlx1"],
      ["two-pre", "onecolumn", R`\twocolumn`, "", R`T\footnote{TF}`, R`Al`, "TAlx1"],
      ["one-body", "journal", "", R`\onecolumn`, R`T\footnote{TF}`, R`Al`, "TAlx1TF"],
      ["one-pre", "journal", R`\onecolumn`, "", R`T\footnote{TF}`, R`Al`, "TAlx1TF"],
      ["one-two", "journal", "", R`\onecolumn\twocolumn`, R`T\footnote{TF}`, R`Al`, "TAlx1"],
      ["tech-two", "technote", "", R`\twocolumn`, R`T\footnote{TF}`, R`Al`, "TAlx1TF"],
      ["conf-one", "conference", "", R`\onecolumn`, R`T\footnote{TF}`, R`Al\footnote{AF}`, "TAlx1TF"],
      ["mem-note", "conference,onecolumn", "", "", R`T\IEEEmembership{M\footnote{Hid}}`, R`Al`, "TAlx1"],
      ["mem-note-open", "conference,onecolumn", R`\IEEEoverridecommandlockouts`, "", R`T\IEEEmembership{M\footnote{Sh}}`, R`Al`, "TMAlx1Sh"],
      ["mem-thanks-open", "conference,onecolumn", R`\IEEEoverridecommandlockouts`, "", R`T\IEEEmembership{M\thanks{Sh}}`, R`Al`, "TMAlx1Sh"],
      ["nest-note", "conference,onecolumn", "", "", R`T\footnote{F\IEEEmembership{A\IEEEmembership{B}C}D}`, R`Al`, "TAlx1FD"],
      ["nest-note-open", "conference,onecolumn", R`\IEEEoverridecommandlockouts`, "", R`T\footnote{F\IEEEmembership{A\IEEEmembership{B}C}D}`, R`Al`, "TAlx1FABCD"],
      ["nest-title", "conference,onecolumn", "", "", R`T\IEEEmembership{A\IEEEmembership{B}C}D`, R`Al`, "TDAlx1"],
      ["nest-title-open", "conference,onecolumn", R`\IEEEoverridecommandlockouts`, "", R`T\IEEEmembership{A\IEEEmembership{B}C}D`, R`Al`, "TABCDAlx1"],
      ["nest-mix-open", "conference,onecolumn", R`\IEEEoverridecommandlockouts`, "", R`T\IEEEmembership{A\footnote{F\IEEEmembership{B}G}C}D`, R`Al`, "TACDAlx1FBG"],
      ["solo", "onecolumn", "", "", R`\footnote{Solo}`, null, "x1Solo"],
      ["solo-two", "journal", "", "", R`\footnote{Solo}`, null, "x1"],
      ["solo-thanks", "journal", "", "", R`\thanks{Solo}`, null, "x1Solo"],
      // (one in a \parbox or underlined is lost, but not a minipage's)
      ["parbox", "technote", "", "", R`T\parbox{3cm}{U\footnote{F}}V\footnote{G}`, "Al", "TUVAlx1G"],
      ["underline", "technote", "", "", R`T\underline{U\footnote{F}\thanks{H}}V`, R`\underline{Al\footnote{G}}`, "TUVAlx1H"],
      ["mini-underline", "technote", "", "", "T", R`\begin{minipage}{4cm}\underline{A\footnote{N}}\end{minipage}`, "TAx1N"],
      ["mini-parbox", "journal,onecolumn", "", "", "T", R`\begin{minipage}{4cm}\parbox{3cm}{A\footnote{N}}\end{minipage}`, "TAx1N"],
      ["parbox-mini", "technote", "", "", "T", R`\parbox{4cm}{\begin{minipage}{3cm}A\footnote{N}\end{minipage}}`, "TAx1N"],
      ["mini-two-column", "journal", "", "", R`T\footnote{L}`, R`\begin{minipage}{4cm}A\footnote{N}\end{minipage}`, "TAx1N"],
      ["link-in-box", "technote", R`\usepackage{hyperref}`, "", R`T\mbox{\hyperlink{d}{A\footnote{N}}}\hyperlink{d}{B\footnote{M}}`, "Al", "TABAlx1M"],
    ]) {
      const got = new Engine().update(R`\documentclass[${opt}]{IEEEtran}` + pre + R`\begin{document}` + before + R`\title{${title}}` + (author === null ? "" : R`\author{${author}}`) + R`\maketitle x\footnote{c}\end{document}`).chunks.join("").replace(/<[^>]*>/g, "").replace(/\s+/g, "");
      check("ieee-notes-" + n, got === want + "1c", [got, want]);
    }
    // (a box around the \title itself isn't one in it; in a minipage around \maketitle a box's is kept)
    for (const [n, body, want] of [
      ["title-in-parbox", R`\parbox{3cm}{\title{T\footnote{F}}\author{\underline{Al\footnote{G}}}}\maketitle x`, "TAlxF"],
      ["title-in-mbox", R`\mbox{\title{T\footnote{F}}\author{Al}}\maketitle x`, "TAlxF"],
      ["maketitle-in-minipage", R`\title{T\underline{A\footnote{F}}}\author{\parbox{3cm}{B\footnote{G}}}\begin{minipage}{8cm}\maketitle x\end{minipage}`, "TABxFG"],
    ]) {
      const got = new Engine().update(R`\documentclass[technote]{IEEEtran}\begin{document}` + body + R`\end{document}`).chunks.join("").replace(/<[^>]*>/g, "").replace(/\s+/g, "");
      check("ieee-notes-" + n, got === want, [got, want]);
    }
  }
}
// ---- installed for the worker's life: the next document, an article, renders exactly as before
{
  const e = new Engine(); html(REV, e);
  const after = html(ART, e), fresh = html(ART);
  const a2 = new Engine(); html(REV, a2);
  check("installed: an article using \\affiliation, \\ead, \\sep, keyword... renders byte for byte as before, its problems the same", html(ART2, a2) === art2Before && JSON.stringify(new Engine().update(ART2).problems) === art2Problems, { after: html(ART2).slice(0, 400), before: art2Before.slice(0, 400) });
  check("installed: an article after a revtex document in the same engine renders as without the chunk", after === artBefore && fresh === artBefore, { after: after.slice(0, 300), before: artBefore.slice(0, 300) });
}

// ---- the list of a .bib without a .bbl, in the order cited: each field's citations where the class prints them, an
// abstract's where it is read; what isn't printed (REVTeX's \keywords, a conference's \thanks), not cited. Each list as
// pdflatex and bibtex, run until nothing changed, make it; and every citation in the title block numbered
{
  const B = await import("./bib.ts"), { engineInputs, renderInputs, inputsVersion } = await import("./inputs.ts");
  const BIB = "@misc{a, author={Ann Abel}, title={First}, year=2001}\n@misc{b, author={Bo Berg}, title={Second}, year=2002}\n@misc{c, author={Cy Cole}, title={Third}, year=2003}\n@misc{d, author={Di Dorn}, title={Fourth}, year=2004}\n";
  const known = new Map([["/ex/paper.bbl", { absent: true }], ["/ex/refs.bib", { text: BIB }]]);
  for (const [n, cls, pre, body, want] of [
      ["elsarticle", "elsarticle", "", "\\begin{frontmatter}\\title{Response to \\cite{a}}\\author{Author}\\end{frontmatter} B \\cite{b}.\n\\bibliographystyle{elsarticle-num}", "a,b"],
      ["elsarticle-only", "elsarticle", "", "\\begin{frontmatter}\\title{Response to \\cite{a}}\\author{Author}\\end{frontmatter}\n\\bibliographystyle{elsarticle-num}", "a"],
      ["elsarticle-fields", "elsarticle", "", "\\begin{frontmatter}\\author{Au \\cite{c}\\corref{r}}\\cortext[r]{R \\cite{a}}\\title{T \\cite{d}}\\end{frontmatter} B \\cite{b}.\n\\bibliographystyle{elsarticle-num}", "a,d,c,b"],
      ["elsarticle-abstract", "elsarticle", "", "\\begin{frontmatter}\\title{T \\cite{d}}\\author{Au}\\begin{abstract}\\cite{a}\\end{abstract}\\end{frontmatter} B \\cite{b}.\n\\bibliographystyle{unsrt}", "a,d,b"],
      ["revtex", "revtex4-2", "", "\\title{Response to \\cite{a}}\\author{Author}\\maketitle B \\cite{b}.\n\\bibliographystyle{apsrev4-2}", "a,b"],
      ["revtex-fields", "revtex4-2", "", "\\date{D \\cite{a}}\\author{Au}\\thanks{N \\cite{c}}\\title{T \\cite{d}}\\maketitle B \\cite{b}.\n\\bibliographystyle{unsrt}", "d,c,a,b"],
      ["revtex-prl", "[prl]{revtex4-2", "", "\\title{T \\cite{d}}\\author{Au}\\thanks{N \\cite{a}}\\maketitle B \\cite{b}.\n\\bibliographystyle{unsrt}", "d,b,a"],
      ["revtex-prb-4-1", "[prb]{revtex4-1", "", "\\title{T \\cite{d}}\\author{Au}\\thanks{N \\cite{a}}\\maketitle B \\cite{b}.\n\\bibliographystyle{unsrt}", "d,b,a"],
      ["revtex-prb-4-2", "[prb]{revtex4-2", "", "\\title{T \\cite{d}}\\author{Au}\\thanks{N \\cite{a}}\\maketitle B \\cite{b}.\n\\bibliographystyle{unsrt}", "d,a,b"],
      ["revtex-abstract", "revtex4-2", "", "\\title{T \\cite{d}}\\author{Au}\\begin{abstract}\\cite{a}\\end{abstract}\\maketitle B \\cite{b}.\n\\bibliographystyle{unsrt}", "a,d,b"],
      ["revtex-keywords", "[showkeys]{revtex4-2", "", "\\title{T \\cite{d}}\\author{Au}\\keywords{K \\cite{c}}\\maketitle B \\cite{b}.\n\\bibliographystyle{unsrt}", "d,c,b"],
      ["revtex-keywords-not-shown", "revtex4-2", "", "\\title{T \\cite{d}}\\author{Au}\\keywords{K \\cite{c}}\\maketitle B \\cite{b}.\n\\bibliographystyle{unsrt}", "d,b"],
      ["aastex", "aastex701", "", "\\title{T \\cite{d}}\\author{Au \\cite{a}}\\email{x}\\affiliation{F \\cite{c}}\\section{S} B \\cite{b}.\n\\bibliographystyle{unsrt}", "d,a,c,b"],
      ["ieeetran", "IEEEtran", "", "\\title{T \\cite{d}\\thanks{N \\cite{a}}}\\author{Au \\cite{c}}\\maketitle B \\cite{b}.\n\\bibliographystyle{IEEEtran}", "d,c,a,b"],
      ["ieeetran-conference", "[conference]{IEEEtran", "", "\\title{T \\cite{d}\\thanks{N \\cite{a}}}\\author{Au \\cite{c}}\\maketitle B \\cite{b}.\n\\bibliographystyle{IEEEtran}", "d,c,b"],
      // (a \footnote's where it is written, whether its text is printed or not; a conference's membership isn't printed)
      ["ieeetran-footnote", "IEEEtran", "", "\\title{T\\footnote{x \\cite{c}}\\thanks{n \\cite{a}} \\cite{d}}\\author{A}\\maketitle B \\cite{b}.\n\\bibliographystyle{unsrt}", "c,d,a,b"],
      ["ieeetran-conference-footnote", "[conference]{IEEEtran", "", "\\title{T\\footnote{x \\cite{c}} \\cite{d}}\\author{A}\\maketitle B \\cite{b}.\n\\bibliographystyle{unsrt}", "c,d,b"],
      ["ieeetran-conference-membership", "[conference]{IEEEtran", "", "\\title{T}\\author{A\\IEEEmembership{M \\cite{a}\\footnote{\\cite{c}}}\\footnote{y \\cite{d}}}\\maketitle B \\cite{b}.\n\\bibliographystyle{unsrt}", "d,b"],
      ["ieeetran-membership", "IEEEtran", "", "\\title{T}\\author{A\\IEEEmembership{M \\cite{a}\\footnote{\\cite{c}}}\\footnote{y \\cite{d}}}\\maketitle B \\cite{b}.\n\\bibliographystyle{unsrt}", "a,c,d,b"],
      ["ieeetran-conference-unlocked", "[conference]{IEEEtran", "\\IEEEoverridecommandlockouts", "\\title{T}\\author{A\\IEEEmembership{M \\cite{a}\\thanks{\\cite{c}}} \\cite{d}}\\maketitle B \\cite{b}.\n\\bibliographystyle{unsrt}", "a,d,c,b"]]) {
    let made; const main = "\\documentclass" + (cls[0] === "[" ? "" : "{") + cls + "}\n" + pre + "\n\\begin{document}\n" + body + "\n\\bibliography{refs}\n\\end{document}\n";
    const { r } = renderInputs((cited) => engineInputs("/ex/paper.tex", known, false, main, (...x) => (made = B.bblFor(...x)), cited), (ei) => new Engine().update(main, { cold: true, inputs: { files: ei.files, resolve: ei.resolve, jobname: ei.jobname, version: inputsVersion(ei, 1) } }));
    const got = [...made.bbl.matchAll(/\\bibitem(?:\[[^\n]*\])?\{(\w)\}/g)].map((m) => m[1]).join();
    check("cited-order-" + n, got === want && (n.startsWith("ieeetran-conference") || !r.chunks.join("").includes('class="missing"')), got);
  }
}

const failed = results.filter(([, ok]) => !ok);
console.log(failed.length ? `FAIL: ${failed.length} of ${results.length}` : `ok: journal classes' front matter, ${results.length} checks`);
if (failed.length) process.exit(1);
