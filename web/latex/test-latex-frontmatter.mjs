// ci: checks.3 order=160 runner=bun
// Journal classes' front matter (engine/frontmatter.mjs, a lazy chunk): the title block as revtex4-2, aastex701 and
// elsarticle print it, each row a minimal synthetic document whose expected text was read from TeX Live 2023's output
// (pdftotext) of the same document: these classes are LPPL, so their output and documentation only, never their source.
// Each row failed before the chunk: the article's title block kept only the last \author, and \affiliation, \ead,
// \corref, \cortext, \sep, keyword and acknowledgments were unknown.
//   bun web/latex/test-latex-frontmatter.mjs
import katex from "katex";
import { setKatex, installFrontmatter } from "./engine/render.mjs";
import { Engine, declaresFrontmatter } from "./engine/pipeline.mjs";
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
  check("the preload sees the class in the text, with options and spaces", declaresFrontmatter("\\documentclass[aps, prl]{ revtex4-2 }") && declaresFrontmatter("\\documentclass{aastex631}") && declaresFrontmatter("\\documentclass[preprint,12pt]{elsarticle}") && !declaresFrontmatter("\\documentclass{article}") && !declaresFrontmatter("\\documentclass{revtex4}"), null);
}
const artBefore = html(ART), art2Before = html(ART2), art2Problems = JSON.stringify(new Engine().update(ART2).problems);
installFrontmatter(frontmatterCode);

// ---- revtex4-2
{
  const t = text(html(REV));
  check("revtex: authors with the same affiliations together, 'A and B', their affiliation below", t.includes("A Sample Title Alice One and Bob Two First Institute, Some City Carol Three ^∗ Second Lab, Other Town and Third Place, Far Away"), t);
  check("revtex: an email is a footnote, its mark on the author's name", t.includes("Carol Three ^∗") && t.includes("∗ carol@example.org"), t);
  check("revtex: (Dated: ...) after the authors, then the abstract written before \\maketitle, inside the title block", /Far Away \(Dated: December 18, 2026\) Short abstract text here\./.test(t), t);
  check("revtex: the acknowledgments' heading, ACKNOWLEDGMENTS (prb)", t.includes("ACKNOWLEDGMENTS We thank the reviewers."), t);
  const prl = text(html(REV.replace("[aps,prb]", "[aps,prl]")));
  check("revtex: Physical Review Letters' acknowledgments have no heading", !prl.includes("ACKNOWLEDGMENTS") && prl.includes("We thank the reviewers."), prl);
  const sup = text(html(REV.replace("[aps,prb]", "[aps,prb,superscriptaddress]")));
  check("revtex superscriptaddress: 'A,1 B,1 and C2, 3', then the affiliations numbered", sup.includes("Alice One, ^1 Bob Two, ^1 and Carol Three ^2, 3 ^∗ ^1 First Institute, Some City ^2 Second Lab, Other Town ^3 Third Place, Far Away"), sup);
  const nodate = text(html(REV.replace("\\date{December 18, 2026}", "\\date{}")));
  check("revtex: an empty \\date prints no (Dated: ...)", !nodate.includes("Dated"), nodate);
  const nod = text(html(REV.replace("\\date{December 18, 2026}\n", "")));
  check("revtex: no \\date, no (Dated: ...), as TeX's output", !nod.includes("Dated"), nod);
  // (TeX: 'Alice One,∗ Bob Two, and Carol Three†', 'First Institute'; notes ∗ a@x.org, † c@x.org; a later \maketitle prints nothing)
  const grp = text(html(doc("[aps,prb]{revtex4-2}", "\\title{T}\n\\author{Alice One}\n\\email{a@x.org}\n\\author{Bob Two}\n\\affiliation{First Institute}\n\\author{Carol Three}\n\\email{c@x.org}\n\\affiliation{First Institute}\n\\maketitle", "Body.\n\\author{Dan Four}\n\\maketitle\nMore.")));
  check("revtex: groups with the same affiliation join, 'A, B, and C', each email's mark on its name", grp.includes("Alice One ^∗ , Bob Two, and Carol Three ^† First Institute") && grp.includes("∗ a@x.org") && grp.includes("† c@x.org"), grp);
  check("revtex: a second \\maketitle prints nothing (a supplement's authors aren't added)", !grp.includes("Dan Four") && grp.includes("Body. More."), grp);
  const alt = text(html(REV.replace("\\email{carol@example.org}", "\\altaffiliation{Fourth Site, Elsewhere}")));
  check("revtex: \\altaffiliation is a footnote, 'Also at ...'", alt.includes("∗ Also at Fourth Site, Elsewhere"), alt);
}

// ---- aastex701
{
  const h = html(AAS), t = text(h);
  check("aastex: the authors with numbered affiliations, 'A1 and B1, 2'", t.includes("A Sample Title Alice One ^1 and Bob Two ^1, 2 ^1 First Institute, Some City ^2 Second Lab, Other Town"), t);
  // (the corresponding author's note is a footnote at the page's foot in TeX; here after the block, before a \keywords written later)
  check("aastex: the title block printed with the abstract (no \\maketitle), ABSTRACT, then Keywords", /Second Lab, Other Town ABSTRACT Short abstract text here\. (Corresponding author: Alice One )?Keywords: Stars \(1\) — Galaxies \(2\) 1 Intro/.test(t), t);
  check("aastex: the corresponding author's note; emails not in the title block", t.includes("Corresponding author: Alice One") && !t.includes("alice@example.org"), t);
  check("aastex: the acknowledgments' heading", t.includes("ACKNOWLEDGMENTS We thank the reviewers."), t);
  const twice = html(AAS.replace("\\keywords{", "\\maketitle\n\\keywords{"));
  check("aastex: a \\maketitle after the abstract prints no second title block", (twice.match(/class="titleblock"/g) || []).length === 1, twice.length);
}

// ---- elsarticle
{
  const t = text(html(ELS));
  check("elsarticle: authors with lettered affiliations and the corresponding mark, 'Aa,∗, Ba,b'", t.includes("A Sample Title Alice One ^a,∗ , Bob Two ^a,b ^a First Institute, Some City, Nowhere ^b Second Lab, Other Town"), t);
  check("elsarticle: Abstract, then Keywords joined by \\sep, then the corresponding note", /Abstract Short abstract text here\. Keywords: alpha, beta, gamma ∗ Corresponding author/.test(t), t);
  check("elsarticle: \\ead prints nothing in the title block, as TeX's output", !t.includes("alice@example.org"), t);
  const one = text(html(ELS.replace("\\author[inst1]{Alice One\\corref{cor1}}", "\\author{Alice One}").replace(/\\author\[inst1,inst2\]\{Bob Two\}\n\\affiliation\[inst1\]\{[^\n]*\}\n\\address\[inst2\]/, "\\address")));
  check("elsarticle: one affiliation without a key has no letter", one.includes("Alice One Second Lab, Other Town") && !one.includes("^a"), one);
}

// ---- installed for the worker's life: the next document, an article, renders exactly as before
{
  const e = new Engine(); html(REV, e);
  const after = html(ART, e), fresh = html(ART);
  const a2 = new Engine(); html(REV, a2);
  check("installed: an article using \\affiliation, \\ead, \\sep, keyword... renders byte for byte as before, its problems the same", html(ART2, a2) === art2Before && JSON.stringify(new Engine().update(ART2).problems) === art2Problems, { after: html(ART2).slice(0, 400), before: art2Before.slice(0, 400) });
  check("installed: an article after a revtex document in the same engine renders as without the chunk", after === artBefore && fresh === artBefore, { after: after.slice(0, 300), before: artBefore.slice(0, 300) });
}

const failed = results.filter(([, ok]) => !ok);
console.log(failed.length ? `FAIL: ${failed.length} of ${results.length}` : `ok: journal classes' front matter, ${results.length} checks`);
if (failed.length) process.exit(1);
