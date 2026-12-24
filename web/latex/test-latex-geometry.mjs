// ci: checks.3 order=162 runner=bun
// (checks.3 with the other latex suites; no browser and no build output needed, a second)
// The page a document asks for (engine/page.mjs, the render's page): its paper, text width and margins from the class's
// options and geometry's. Each row is a minimal synthetic document, and its numbers are TeX Live's output for the same
// document: \the\textwidth, \the\paperwidth, and \oddsidemargin and \topmargin plus 1in and the head (the classes and
// geometry are LPPL, so only their documentation and output are used). Each row failed before this: the render had no
// page, a4paper and geometry were dropped, and the preview's page was always Letter at one width.
//   bun web/latex/test-latex-geometry.mjs
import katex from "katex";
import { setKatex, installTables, installLengths, installGeometry } from "./engine/render.mjs";
installTables(await import("./engine/tables.mjs"));
installLengths(await import("./engine/lengths.mjs"));
import { Engine, declaresGeometry } from "./engine/pipeline.mjs";
import { pageOf } from "./engine/page.mjs";
import * as geometryCode from "./engine/geometry.mjs";
import { previewResult } from "./preview-result.ts";

setKatex(katex.renderToString, katex.__renderToHTMLTree);
const results = [];
const check = (name, ok, detail) => { results.push([name, !!ok]); if (!ok) console.log("FAIL", name, JSON.stringify(detail)?.slice(0, 600)); };
const IN = 72.27, MM = IN / 25.4;
const page = (pre, cls = "article", opt = "", body = "Some text.") => new Engine().update(`\\documentclass${opt ? `[${opt}]` : ""}{${cls}}\n${pre}\n\\begin{document}\n${body}\n\\end{document}\n`).page;
const near = (a, b, e = 0.02) => typeof a === "number" && Math.abs(a - b) <= e;
// (TeX's numbers: textwidth in pt; left as 1in + \oddsidemargin; top as 1in + \topmargin + \headheight + \headsep, in pt)
const tex = (p, { pw, ph, tw, left, top, th }) => p && near(p.paper[0], pw / MM) && near(p.paper[1], ph / MM) && near(p.textwidth, tw, 0.005) &&
  near(p.margins[0], left / MM) && near(p.margins[1], (pw - left - tw) / MM) && (top == null || (near(p.margins[2], top / MM) && near(p.margins[3], (ph - top - th) / MM)));
const LETTER = [614.295, 794.96999], A4 = [597.50787, 845.04684];

// ---- before geometry's chunk is installed (engine/geometry.mjs, lazy): the class's page, and the render asks for it;
//  the preload sees geometry loaded in the text's first 4 KiB, not in a comment
{
  const before = new Engine().update("\\documentclass[a4paper]{article}\n\\usepackage[margin=2cm]{geometry}\n\\begin{document}x\\end{document}");
  check("before install: a document loading geometry has its class's page (TeX's a4 article: 345pt) and asks for the chunk", near(before.page.textwidth, 345) && near(before.page.paper[0], 210) && before.needGeometry === true, before.page);
  const plain = new Engine().update("\\documentclass[a4paper]{article}\n\\begin{document}x\\end{document}");
  check("before install: a document without geometry doesn't ask for it", !plain.needGeometry && near(plain.page.textwidth, 345), null);
  // (the review's cases: a comment's package name, \\verb's text and another package's name don't fetch it; an escaped
  //  \\% before it and a declaration whose comment carries it over a line do)
  const PRELOAD = [
    ["\\usepackage{geometry}", true], ["\\usepackage{amsmath,geometry}", true], ["\\usepackage[\n  margin=2cm,\n  a4paper]{geometry}", true],
    ["\\RequirePackage{ geometry }", true], ["\\newcommand{\\tax}{20\\%}\\usepackage[margin=2cm]{geometry}", true],
    ["\\usepackage% layout\n[margin=2cm]{geometry}", true], ["a\\\\% c\n\\usepackage{geometry}", true], ["%x\n%y\n\\usepackage{geometry}", true],
    ["% \\usepackage{geometry}", false], ["\\usepackage{amsmath}", false], ["\\usepackage{amsmath,% geometry\ngraphicx}", false],
    ["\\verb|\\usepackage{geometry}|", false], ["\\usepackage{geometry-tools}", false], ["a%b\n%c \\usepackage{geometry}", false],
    ["%".repeat(5000) + "\n\\usepackage{geometry}", false],
    // (\verb's delimiter a *, a letter after the star, or after spaces; a % in its text, no comment; \\ then verb, no \verb)
    ["\\verb*|\\usepackage{geometry}|", false], ["\\verb**\\usepackage{geometry}*", false], ["\\verb*q\\usepackage{geometry}q", false],
    ["\\verb* |\\usepackage{geometry}|", false], ["\\verb |\\usepackage{geometry}|", false], ["\\verb*|\\usepackage{geometry}%|", false],
    ["\\verb|%|\\usepackage{geometry}", true], ["\\\\verb|\\usepackage{geometry}|", true],
  ];
  const wrong = PRELOAD.filter(([t, w]) => declaresGeometry(t) !== w);
  check("the preload: geometry declared in the first 4,096 characters as TeX reads them (comments, \\verb, exact names)", !wrong.length, wrong);
  check("pageOf without the chunk: geometry's options not read", near(pageOf("article", "", ["margin=1in"]).textwidth, 345), null);
}
installGeometry(geometryCode);

{
  const p = page("");
  check("letter by default: article 10pt (TeX: paper 614.295pt x 794.97pt, \\textwidth 345pt, \\oddsidemargin 62pt, \\topmargin 16pt, \\textheight 550pt)",
    tex(p, { pw: LETTER[0], ph: LETTER[1], tw: 345, left: IN + 62, top: IN + 16 + 12 + 25, th: 550 }) && p.ptsize === 10 && p.base === 345, p);
  const q = page("\\usepackage[hmargin=26mm,vmargin=26mm]{geometry}", "article", "11pt,a4paper");
  check("a4paper with geometry's hmargin=26mm, vmargin=26mm (TeX: paper 597.508pt x 845.047pt, \\textwidth 449.55356pt: 210 mm less 2 x 26 mm)",
    tex(q, { pw: A4[0], ph: A4[1], tw: 449.55356, left: 26 * MM, top: 26 * MM, th: 697.09253 }) && q.ptsize === 11 && q.base === 360, q);
  const a = page("", "amsart");
  check("amsart's defaults on letter (TeX: \\textwidth 360pt, \\oddsidemargin 54.8775pt, \\textheight 584pt)", tex(a, { pw: LETTER[0], ph: LETTER[1], tw: 360, left: IN + 54.8775, top: IN + 22.215 + 8 + 14, th: 584 }), a);
  const a4 = page("", "amsart", "12pt,a4paper");
  check("amsart's on a4, any size (TeX: \\textwidth 360pt, \\oddsidemargin 46.48395pt, \\textheight 632pt)", tex(a4, { pw: A4[0], ph: A4[1], tw: 360, left: IN + 46.48395, top: IN + 23.25343 + 8 + 14, th: 632 }) && a4.base === 360, a4);
  const l = page("", "article", "landscape");
  check("landscape: the paper turned (TeX: 794.97pt x 614.295pt, \\textwidth 345pt, \\oddsidemargin 152pt, \\textheight 370pt)", tex(l, { pw: LETTER[1], ph: LETTER[0], tw: 345, left: IN + 152, top: IN + 16 + 37, th: 370 }), l);
  const gl = page("\\usepackage[landscape,margin=2cm]{geometry}", "article", "a4paper");
  check("geometry's landscape on a4 (TeX: \\textwidth 731.23584pt)", tex(gl, { pw: A4[1], ph: A4[0], tw: 731.23584, left: 20 * MM, top: 20 * MM, th: 483.69687 }), gl);
  for (const [opt, tw, left] of [["12pt,a4paper", 390, 31], ["11pt", 360, 54], ["a5paper", 276, 0], ["b5paper", 345, 5], ["executivepaper", 345, 17]]) {
    const r = page("", "article", opt);
    check(`article [${opt}] (TeX: \\textwidth ${tw}pt, \\oddsidemargin ${left}pt)`, near(r.textwidth, tw, 0.005) && near(r.margins[0], (IN + left) / MM), r);
  }
  const b = page("", "book", "11pt,a4paper");
  check("book: its odd pages' margin (TeX: \\oddsidemargin 22pt)", near(b.textwidth, 360) && near(b.margins[0], (IN + 22) / MM), b);
}

// ---- geometry's options, as TeX's output has them
{
  const rows = [
    ["\\usepackage{geometry}", 430.00462, 19.8752, "loaded with no options: its scale, 0.7"],
    ["\\usepackage[margin=1in]{geometry}", 469.75502, 0, "margin"],
    ["\\usepackage[left=2cm,right=4cm]{geometry}", 443.57848, -15.36449, "left and right"],
    ["\\usepackage[lmargin=2cm,rmargin=3cm]{geometry}", 472.03123, -15.36449, "lmargin and rmargin"],
    ["\\usepackage[hmargin={2cm,3cm}]{geometry}", 472.03123, -15.36449, "hmargin's pair"],
    ["\\usepackage[textwidth=15cm]{geometry}", 426.79134, 21.48184, "textwidth, centred"],
    ["\\usepackage[width=15cm]{geometry}", 426.79134, 21.48184, "width"],
    ["\\usepackage[hscale=0.8]{geometry}", 491.43787, -10.84143, "hscale"],
    ["\\usepackage[total={10cm,20cm}]{geometry}", 284.52756, 92.61372, "total"],
    ["\\usepackage[left=3cm]{geometry}", 436.79155, 13.08827, "one margin: the other the scale's"],
    ["\\usepackage[right=3cm]{geometry}", 436.79155, 19.8752, "the other margin alone"],
    ["\\usepackage[left=2cm,hmarginratio=1:2]{geometry}", 443.57849, -15.36449, "a margin and hmarginratio"],
    ["\\usepackage[textwidth=12cm,left=2cm]{geometry}", 341.43306, -15.36449, "textwidth and left"],
    ["\\usepackage[margin=5em]{geometry}", 514.29485, -22.26991, "a length in em"],
    ["\\usepackage{geometry}\\geometry{margin=3cm}", 443.57848, 13.08827, "\\geometry in the preamble"],
    ["\\usepackage[a4paper,margin=2cm]{geometry}", 483.69687, -15.36449, "geometry's paper", A4],
    ["\\usepackage[paperwidth=20cm,paperheight=25cm]{geometry}", 398.33684, 13.08914, "paperwidth and paperheight", [569.05511, 711.3189]],
  ];
  for (const [pre, tw, osm, what, paper = LETTER] of rows) {
    const p = page(pre);
    check(`geometry: ${what} (TeX: \\textwidth ${tw}pt)`, p && near(p.textwidth, tw, 0.005) && near(p.margins[0], (IN + osm) / MM) && near(p.paper[0], paper[0] / MM) && near(p.paper[1], paper[1] / MM), p);
  }
  const tw2 = page("\\usepackage[textwidth=15cm]{geometry}", "article", "twoside");
  check("geometry two-sided: the margins 2:3 (TeX: \\oddsidemargin 2.73148pt)", near(tw2.margins[0], (IN + 2.73148) / MM), tw2);
  const inc = page("\\usepackage[margin=2cm,includehead]{geometry}");
  check("geometry's includehead: the head inside the top margin (TeX: \\textheight 644.15898pt)", near(inc.margins[2], (IN - 15.36449 + 37) / MM) && near(inc.margins[3], 20), inc);
  const v = page("\\usepackage[top=1cm]{geometry}");
  check("geometry: top alone (TeX: \\textheight 671.11987pt, \\topmargin -80.81725pt)", near(v.margins[2], 10) && near(v.margins[3], (LETTER[1] - (IN - 80.81725 + 37) - 671.11987) / MM), v);
  check("geometry's pass: the class's page", near(page("\\usepackage[pass,margin=1cm]{geometry}").textwidth, 345), null);
  const late = page("\\usepackage[margin=3cm]{geometry}", "article", "", "Text. \\geometry{margin=1cm} More.");
  check("\\geometry in the body: not the page's (geometry's is the preamble's)", near(late.textwidth, LETTER[0] - 2 * 30 * MM, 0.01), late);
}

// ---- the review's rows (TeX Live's output for each, the same in 2023 and 2025): the class's sides, the AMS classes'
//  papers and sides, Booleans with values, a later option over an earlier, over-specified sides, scales, single
//  values, text height against total height, the head, foot and marginal notes included, length forms, a global paper
{
  const rows = [
    ["two-sided article, no geometry", "article", "twoside", "", 614.295, 794.96999, 345.0, 550.0, 35.0, 53.0],
    ["one-sided book", "book", "oneside", "", 614.295, 794.96999, 345.0, 550.0, 62.0, 52.06749],
    ["two-sided report", "report", "twoside", "", 614.295, 794.96999, 345.0, 550.0, 35.0, 53.0],
    ["amsart two-sided under geometry: left alone", "amsart", "a4paper", "\\usepackage[left=2cm]{geometry}", 597.50787, 845.04684, 468.90071, 591.5302, -15.36449, 29.13666],
    ["amsproc with geometry, no options", "amsproc", "", "\\usepackage{geometry}", 614.295, 794.96999, 430.00462, 556.47656, 1.44614, 23.12738],
    ["amsart ignores a5paper", "amsart", "a5paper", "", 614.295, 794.96999, 360.0, 584.0, 54.8775, 44.215],
    ["amsart ignores legalpaper", "amsart", "legalpaper", "", 614.295, 794.96999, 360.0, 584.0, 54.8775, 44.215],
    ["landscape=true", "article", "", "\\usepackage[a4paper,landscape=true,margin=2cm]{geometry}", 845.04684, 597.50787, 731.23584, 483.69687, -15.36449, -15.36449],
    ["pass=false", "article", "", "\\usepackage[pass=false,margin=2cm]{geometry}", 614.295, 794.96999, 500.484, 681.15898, -15.36449, -15.36449],
    ["book with twoside=false", "book", "", "\\usepackage[twoside=false]{geometry}", 614.295, 794.96999, 430.00462, 556.47656, 19.8752, 23.12738],
    ["a later \\geometry{margin} over an earlier left", "article", "", "\\usepackage[left=3cm]{geometry}\\geometry{margin=2cm}", 614.295, 794.96999, 500.484, 681.15898, -15.36449, -15.36449],
    ["margin after left in one list", "article", "", "\\usepackage[left=3cm,margin=2cm]{geometry}", 614.295, 794.96999, 500.484, 681.15898, -15.36449, -15.36449],
    ["margins over a textwidth also given", "article", "", "\\usepackage[margin=2cm,textwidth=12cm]{geometry}", 614.295, 794.96999, 500.484, 681.15898, -15.36449, -15.36449],
    ["scale and one margin", "article", "", "\\usepackage[scale=0.8,left=1cm]{geometry}", 614.295, 794.96999, 491.43787, 635.97841, -43.81725, -8.67337],
    ["vscale and top", "article", "", "\\usepackage[vscale=0.8,top=2cm]{geometry}", 614.295, 794.96999, 430.00462, 635.97841, 19.8752, -15.36449],
    ["scale={h,v}", "article", "", "\\usepackage[scale={0.8,0.6}]{geometry}", 614.295, 794.96999, 491.43787, 476.98683, -10.84143, 54.92325],
    ["papersize, one value for both", "article", "", "\\usepackage[papersize=15cm]{geometry}", 426.79134, 426.79134, 298.75262, 298.75262, -8.25064, -21.0545],
    ["total, one value for both", "article", "", "\\usepackage[total=10cm]{geometry}", 614.295, 794.96999, 284.52756, 284.52756, 92.61372, 131.90698],
    ["body, one value for both", "article", "", "\\usepackage[body=10cm]{geometry}", 614.295, 794.96999, 284.52756, 284.52756, 92.61372, 131.90698],
    ["textheight the text's, the head outside it", "article", "", "\\usepackage[textheight=18cm,includehead]{geometry}", 614.295, 794.96999, 430.00462, 512.1496, 19.8752, 63.05817],
    ["body={w,h} with includefoot", "article", "", "\\usepackage[body={12cm,18cm},includefoot]{geometry}", 614.295, 794.96999, 341.43306, 512.1496, 64.16098, 28.85815],
    ["book's head and foot included", "book", "", "\\usepackage[margin=2cm,includeheadfoot]{geometry}", 614.295, 794.96999, 500.484, 625.79655, -15.36449, 14.703],
    ["includeall: the marginal notes inside", "article", "", "\\usepackage[margin=2cm,includeall]{geometry}", 614.295, 794.96999, 424.484, 614.15898, -15.36449, 21.63551],
    ["a unit in capitals", "article", "", "\\usepackage[margin=2CM]{geometry}", 614.295, 794.96999, 500.484, 681.15898, -15.36449, -15.36449],
    ["a sign", "article", "", "\\usepackage[margin=+2cm]{geometry}", 614.295, 794.96999, 500.484, 681.15898, -15.36449, -15.36449],
    ["ex at 12pt", "article", "12pt", "\\usepackage[margin=10ex]{geometry}", 614.295, 794.96999, 510.96156, 691.63655, -20.60327, -20.60327],
    ["a class option geometry knows (a3paper)", "article", "a3paper", "\\usepackage{geometry}", 845.04684, 1195.01575, 591.5302, 836.50737, 54.48833, 71.13336],
    ["ex at 11pt, includemp", "article", "11pt", "\\usepackage[margin=10ex,includemp]{geometry}", 614.295, 794.96999, 451.00362, 700.6786, -25.1243, -25.1243],
    ["geometry's paper, the class's marginal notes", "report", "a4paper,twoside", "\\usepackage[includemp,paper=letterpaper]{geometry}", 614.295, 794.96999, 308.00462, 556.47656, 1.44614, 23.12738],
    // (round 2: a text dimension over a total one, whichever comes first; values on paper names; the class's options
    //  with a value, its landscape against a paper's dimensions, the marginal notes' 144pt, ignore*, reset)
    ["a text width over an earlier total", "article", "", "\\usepackage[a4paper,total={16cm,24cm}]{geometry}\\geometry{textwidth=14cm}", 597.50787, 845.04684, 398.33858, 682.86613, 27.31465, -7.3977],
    ["a text width over a later total", "article", "", "\\usepackage[textwidth=14cm,total={16cm,24cm}]{geometry}", 614.295, 794.96999, 398.33858, 682.86613, 35.70822, -27.42847],
    ["a text height over a later total", "article", "", "\\usepackage[textheight=20cm,total={16cm,24cm}]{geometry}", 614.295, 794.96999, 455.24408, 569.05511, 7.25546, 18.09595],
    ["a4paper=true", "article", "", "\\usepackage[a4paper=true,margin=2cm]{geometry}", 597.50787, 845.04684, 483.69687, 731.23584, -15.36449, -15.36449],
    ["a class option with a value isn't geometry's", "article", "margin=2cm", "\\usepackage{geometry}", 614.295, 794.96999, 430.00462, 556.47656, 19.8752, 23.12738],
    ["the class's landscape, a paper by its dimensions: not turned", "article", "landscape", "\\usepackage[paperwidth=20cm,paperheight=30cm,margin=2cm]{geometry}", 569.05511, 853.58267, 455.24411, 739.77167, -15.36449, -15.36449],
    ["the class's landscape, a named paper: turned", "article", "landscape", "\\usepackage[a4paper,margin=2cm]{geometry}", 845.04684, 597.50787, 731.23584, 483.69687, -15.36449, -15.36449],
    ["geometry's landscape after the paper's dimensions", "article", "", "\\usepackage[paperwidth=20cm,paperheight=30cm,landscape,margin=2cm]{geometry}", 853.58267, 569.05511, 739.77167, 455.24411, -15.36449, -15.36449],
    ["geometry's landscape before them", "article", "", "\\usepackage[landscape,paperwidth=20cm,paperheight=30cm,margin=2cm]{geometry}", 853.58267, 569.05511, 739.77167, 455.24411, -15.36449, -15.36449],
    ["includeall in landscape a4: the marginal notes at most 144pt", "article", "landscape,a4paper", "\\usepackage[margin=1in,includeall]{geometry}", 845.04684, 597.50787, 545.50687, 385.9679, 0.0, 37.0],
    ["includeall in landscape letter", "article", "landscape", "\\usepackage[margin=1in,includeall]{geometry}", 794.96999, 614.295, 495.43001, 402.75502, 0.0, 37.0],
    ["ignoremp after includeall", "article", "", "\\usepackage[margin=2cm,includeall,ignoremp]{geometry}", 614.295, 794.96999, 500.484, 614.15898, -15.36449, 21.63551],
    ["reset, then scale", "article", "", "\\usepackage[margin=2cm]{geometry}\\geometry{reset,scale=.8}", 614.295, 794.96999, 491.43787, 635.97841, -10.84143, -8.67337],
    ["reset keeps the class's a4paper", "article", "a4paper", "\\usepackage[margin=2cm]{geometry}\\geometry{reset,scale=.8}", 597.50787, 845.04684, 478.00812, 676.04005, -12.52011, -4.6673],
    ["reset drops geometry's own a4paper", "article", "", "\\usepackage[a4paper,margin=2cm]{geometry}\\geometry{reset,scale=.8}", 614.295, 794.96999, 491.43787, 635.97841, -10.84143, -8.67337],
    // (the narrow: the orientation turned once at most, the class's and geometry's together)
    ["landscape in the class and in geometry: turned once", "article", "landscape", "\\usepackage[landscape]{geometry}", 794.96999, 614.295, 556.47656, 430.00462, 46.97672, 1.44614],
    ["a4paper,landscape class, geometry's landscape and margin (the review's input)", "article", "a4paper,landscape", "\\usepackage[landscape,margin=2cm]{geometry}", 845.04684, 597.50787, 731.23584, 483.69687, -15.36449, -15.36449],
    ["Letter: landscape in both, with margin", "article", "landscape", "\\usepackage[landscape,margin=2cm]{geometry}", 794.96999, 614.295, 681.15898, 500.484, -15.36449, -15.36449],
    ["the class's landscape, geometry's a4paper and landscape", "article", "landscape,a4paper", "\\usepackage[landscape,margin=2cm]{geometry}", 845.04684, 597.50787, 731.23584, 483.69687, -15.36449, -15.36449],
    ["geometry's portrait over the class's landscape", "article", "landscape", "\\usepackage[portrait]{geometry}", 614.295, 794.96999, 430.00462, 556.47656, 19.8752, 23.12738],
    ["geometry's a4paper and portrait over the class's landscape", "article", "landscape", "\\usepackage[a4paper,portrait]{geometry}", 597.50787, 845.04684, 418.25368, 591.5302, 17.3571, 29.13666],
    ["a paper by its dimensions, landscape in both: not turned", "article", "landscape", "\\usepackage[paperwidth=20cm,paperheight=30cm,landscape]{geometry}", 569.05511, 853.58267, 398.33684, 597.50526, 13.08914, 30.16095],
    ["a paper by its dimensions, portrait over the class's landscape: turned", "article", "landscape", "\\usepackage[paperwidth=30cm,paperheight=20cm,portrait]{geometry}", 569.05511, 853.58267, 398.33684, 597.50526, 13.08914, 30.16095],
    ["a paper by its dimensions, portrait alone: as given", "article", "", "\\usepackage[paperwidth=30cm,paperheight=20cm,portrait]{geometry}", 853.58267, 569.05511, 597.50526, 398.33684, 55.7687, -3.9827],
    ["landscape then portrait: the later", "article", "", "\\usepackage[landscape,portrait,a4paper]{geometry}", 597.50787, 845.04684, 418.25368, 591.5302, 17.3571, 29.13666],
    ["\\geometry{landscape} after the class's landscape", "article", "landscape", "\\usepackage[a4paper]{geometry}\\geometry{landscape}", 845.04684, 597.50787, 591.5302, 418.25368, 54.48833, -0.56833],
    // (two columns: the class's text as wide as the paper less 2in, whatever its size; the AMS classes' as in one; under
    //  geometry the marginal notes on both sides)
    ["two columns", "article", "twocolumn", "", 614.295, 794.96999, 469.0, 550.0, 0.0, 53.0],
    ["two columns, a4 at 11pt", "article", "twocolumn,a4paper,11pt", "", 597.50787, 845.04684, 452.0, 595.80026, 0.0, 55.0],
    ["two columns, a4 landscape at 12pt", "article", "twocolumn,landscape,a4paper,12pt", "", 845.04684, 597.50787, 700.0, 345.5, 0.0, 57.0],
    ["two columns, two-sided", "article", "twocolumn,twoside", "", 614.295, 794.96999, 469.0, 550.0, -14.0, 53.0],
    ["two columns over a later onecolumn", "article", "twocolumn,onecolumn", "", 614.295, 794.96999, 469.0, 550.0, 0.0, 53.0],
    ["report in two columns at 11pt", "report", "twocolumn,11pt", "", 614.295, 794.96999, 469.0, 541.40024, 0.0, 58.0],
    ["book in two columns", "book", "twocolumn", "", 614.295, 794.96999, 469.0, 550.0, -14.0, 52.06749],
    ["amsart in two columns: as in one", "amsart", "twocolumn", "", 614.295, 794.96999, 360.0, 584.0, 54.8775, 44.215],
    ["two columns with includemp", "article", "twocolumn", "\\usepackage[margin=2cm,includemp]{geometry}", 614.295, 794.96999, 472.484, 681.15898, -1.36449, -15.36449],
    ["book in two columns with includemp", "book", "twocolumn", "\\usepackage[margin=2cm,includemp]{geometry}", 614.295, 794.96999, 384.484, 681.15898, 42.63551, -15.36449],
    ["geometry's own twocolumn with includemp", "article", "", "\\usepackage[twocolumn,margin=2cm,includemp]{geometry}", 614.295, 794.96999, 348.484, 681.15898, 60.63551, -15.36449],
    ["geometry's onecolumn over the class's two", "article", "twocolumn", "\\usepackage[onecolumn,margin=2cm,includemp]{geometry}", 614.295, 794.96999, 486.484, 681.15898, -15.36449, -15.36449],
    ["a text width in two columns with includemp", "article", "twocolumn,twoside", "\\usepackage[textwidth=8cm,includemp]{geometry}", 614.295, 794.96999, 227.62204, 556.47656, 93.99918, 23.12738],
    // (a length that is a factor of a register: the class's own value, whatever stands before it in the same options;
    //  in a later \geometry, what the one before set, but the columns' width still the class's)
    ["0.8\\paperwidth and .7\\paperheight", "article", "", "\\usepackage[textwidth=0.8\\paperwidth,textheight=.7\\paperheight]{geometry}", 614.295, 794.96999, 491.43787, 556.47656, -10.84143, 23.12738],
    ["0.8\\paperwidth of the class's a4", "article", "a4paper", "\\usepackage[width=0.8\\paperwidth,height=.8\\paperheight]{geometry}", 597.50787, 845.04684, 478.00812, 676.04005, -12.52011, -4.6673],
    ["0.8\\paperwidth beside geometry's a4paper: the class's Letter", "article", "", "\\usepackage[a4paper,textwidth=0.8\\paperwidth]{geometry}", 597.50787, 845.04684, 491.43787, 591.5302, -19.23499, 29.13666],
    ["0.8\\paperwidth of the class's landscape", "article", "landscape", "\\usepackage[a4paper,textwidth=0.8\\paperwidth]{geometry}", 845.04684, 597.50787, 635.97841, 418.25368, 32.26422, -0.56833],
    ["margin=0.1\\paperwidth: the factor to 1/65536", "article", "", "\\usepackage[margin=0.1\\paperwidth]{geometry}", 614.295, 794.96999, 491.42851, 672.1035, -10.83675, -10.83675],
    ["hmargin's pair of factors", "article", "", "\\usepackage[hmargin={.1\\paperwidth,.2\\paperwidth}]{geometry}", 614.295, 794.96999, 430.00464, 556.47656, -10.83675, 23.12738],
    ["papersize of factors", "article", "", "\\usepackage[papersize={.5\\paperwidth,.5\\paperheight}]{geometry}", 307.14749, 397.48499, 215.0023, 278.23827, -26.1974, -24.57132],
    ["1.2\\textwidth, the class's", "article", "", "\\usepackage[textwidth=1.2\\textwidth]{geometry}", 614.295, 794.96999, 413.99895, 556.47656, 27.87804, 23.12738],
    ["\\textwidth and \\textheight themselves", "article", "", "\\usepackage[textwidth=\\textwidth,textheight=\\textheight]{geometry}", 614.295, 794.96999, 345.0, 550.0, 62.3775, 25.71799],
    ["amsart's \\textwidth and \\topmargin", "amsart", "", "\\usepackage[textwidth=1.2\\textwidth,top=.5\\topmargin]{geometry}", 614.295, 794.96999, 431.9989, 688.46512, 0.64844, -61.16249],
    ["book's \\headsep and \\oddsidemargin", "book", "a4paper,11pt", "\\usepackage[textwidth=1.2\\textwidth,top=2\\headsep,left=3\\oddsidemargin]{geometry}", 597.50787, 845.04684, 431.9989, 703.89261, -6.26999, -32.5224],
    ["the head, foot and marginal notes' lengths", "article", "", "\\usepackage[top=2\\headsep,bottom=2\\footskip,left=5\\headheight,right=3\\marginparsep]{geometry}", 614.295, 794.96999, 521.295, 684.96999, -12.26999, -22.26999],
    ["\\marginparwidth", "article", "", "\\usepackage[left=\\marginparwidth]{geometry}", 614.295, 794.96999, 457.14981, 556.47656, -7.26999, 23.12738],
    ["40\\baselineskip at 11pt", "article", "11pt", "\\usepackage[textheight=40\\baselineskip]{geometry}", 614.295, 794.96999, 430.00462, 544.00024, 19.8752, 28.11789],
    ["40\\baselineskip at 12pt", "article", "12pt", "\\usepackage[textheight=40\\baselineskip]{geometry}", 614.295, 794.96999, 430.00462, 580.0, 19.8752, 13.71799],
    ["40\\baselineskip in amsart at 11pt", "amsart", "11pt", "\\usepackage[textheight=40\\baselineskip]{geometry}", 614.295, 794.96999, 430.00462, 520.0, 1.44614, 37.71799],
    ["2\\columnwidth in two columns", "article", "twocolumn", "\\usepackage[textwidth=2\\columnwidth]{geometry}", 614.295, 794.96999, 459.0, 556.47656, 5.3775, 23.12738],
    ["a later \\geometry's \\paperwidth: the earlier's a4", "article", "", "\\usepackage[a4paper]{geometry}\\geometry{textwidth=.8\\paperwidth}", 597.50787, 845.04684, 478.00812, 591.5302, -12.52011, 29.13666],
    ["a later \\geometry's \\textwidth: the earlier's", "article", "", "\\usepackage[textwidth=10cm]{geometry}\\geometry{textwidth=1.2\\textwidth}", 614.295, 794.96999, 341.43219, 556.47656, 64.1614, 23.12738],
    ["a later \\geometry's \\linewidth: the class's", "article", "", "\\usepackage[textwidth=10cm]{geometry}\\geometry{textwidth=1.2\\linewidth}", 614.295, 794.96999, 413.99895, 556.47656, 27.87804, 23.12738],
    ["\\headsep in the same options: the class's", "article", "", "\\usepackage[headsep=1cm,top=2\\headsep]{geometry}", 614.295, 794.96999, 430.00462, 649.57262, 19.8752, -22.27],
    ["\\headsep in a later \\geometry: the earlier's", "article", "", "\\usepackage[headsep=1cm]{geometry}\\geometry{top=2\\headsep}", 614.295, 794.96999, 430.00462, 642.66713, 19.8752, -15.36451],
    ["after pass, the class's \\textwidth", "article", "", "\\usepackage[pass,textwidth=10cm]{geometry}\\geometry{pass=false,left=.2\\textwidth}", 614.295, 794.96999, 284.52756, 556.47656, -3.27104, 23.12738],
    ["after reset, the class's \\paperwidth", "article", "", "\\usepackage[a4paper]{geometry}\\geometry{reset,textwidth=.5\\paperwidth}", 614.295, 794.96999, 307.14749, 556.47656, 81.30376, 23.12738],
    ["two columns, a4 landscape at 10pt: twice the size's width at most", "article", "twocolumn,landscape,a4paper", "", 845.04684, 597.50787, 690.0, null, 5.0, null],
    ["two columns, legal landscape at 12pt", "article", "twocolumn,landscape,legalpaper,12pt", "", 1011.78, 614.295, 780.0, null, 43.0, null],
    ["\\geometry{pass} after the package: the class's \\textwidth again", "article", "", "\\usepackage{geometry}\\geometry{pass}\\geometry{pass=false,textwidth=1.2\\textwidth}", 614.295, 794.96999, 413.99895, null, 27.87804, null],
    ["a negative factor", "article", "", "\\usepackage[left=-.1\\paperwidth,right=2cm]{geometry}", 614.295, 794.96999, 618.82274, null, -133.70323, null],
    ["2\\hsize in two columns", "article", "twocolumn", "\\usepackage[textwidth=2\\hsize]{geometry}", 614.295, 794.96999, 459.0, null, 5.3775, null],
    ["5\\columnsep", "article", "twocolumn", "\\usepackage[left=5\\columnsep,right=2cm]{geometry}", 614.295, 794.96999, 507.3895, null, -22.26999, null],
    ["spaces before a length", "article", "", "\\usepackage[margin={   2cm}]{geometry}", 614.295, 794.96999, 500.484, null, -15.36449, null],
    ["0.8\\paperwidth in a class not known here", "IEEEtran", "", "\\usepackage[textwidth=0.8\\paperwidth]{geometry}", 614.295, 794.96999, 491.43787, null, -10.84143, null],
    // (which registers an option sees: the margins and the body, those before these options; the paper, the head, the foot,
    //  the notes and \columnsep, what the ones before it set, the paper not yet turned)
    ["a paper's width of \\paperwidth: the a4 before it", "article", "", "\\usepackage[a4paper,paperwidth=.8\\paperwidth]{geometry}", 478.00812, 845.04684, 334.60422, 591.5302, -0.56804, 29.13666],
    ["papersize's height sees its width", "article", "", "\\usepackage[papersize={10cm,2\\paperwidth}]{geometry}", 284.52756, 569.05511, 199.16841, 398.33684, -29.59042, -3.9827],
    ["landscape, then papersize of the paper's own: turned once", "article", "", "\\usepackage[landscape]{geometry}\\geometry{papersize={\\paperwidth,\\paperheight}}", 794.96999, 614.295, 556.47656, 430.00462, 46.97672, 1.44614],
    ["a4 landscape, then paperwidth=\\paperwidth: turned once", "article", "", "\\usepackage[a4paper,landscape]{geometry}\\geometry{paperwidth=\\paperwidth}", 845.04684, 597.50787, 591.5302, 418.25368, 54.48833, -0.56833],
    ["landscape, then paperheight=\\paperwidth", "article", "", "\\usepackage[landscape]{geometry}\\geometry{paperheight=\\paperwidth}", 614.295, 614.295, 430.00462, 430.00462, 19.8752, 1.44614],
    ["a landscape class, then a4 with a height of its own", "article", "landscape", "\\usepackage[a4paper]{geometry}\\geometry{paperheight=.5\\paperwidth}", 298.75394, 597.50787, 209.12683, 418.25368, -27.45644, -0.56833],
    ["a landscape class's \\paperwidth in headsep", "article", "landscape", "\\usepackage[headsep=.1\\paperwidth,includehead]{geometry}", 794.96999, 614.295, 556.47656, 338.50278, 46.97672, 92.94799],
    ["marginparsep of the marginparwidth before it", "article", "twocolumn", "\\usepackage[margin=2cm,includemp,marginparwidth=2cm,marginparsep=.25\\marginparwidth]{geometry}", 614.295, 794.96999, 358.22026, 681.15898, 55.76738, -15.36449],
    ["footskip of the headsep before it", "article", "", "\\usepackage[headsep=1cm,footskip=2\\headsep,includefoot]{geometry}", 614.295, 794.96999, 430.00462, 499.57108, 19.8752, 23.12738],
    ["headsep after footskip of it: the class's", "article", "", "\\usepackage[footskip=2\\headsep,headsep=1cm,includefoot]{geometry}", 614.295, 794.96999, 430.00462, 506.47656, 19.8752, 23.12738],
    ["headsep of the a4 before it", "article", "", "\\usepackage[a4paper,headsep=.1\\paperwidth,includehead]{geometry}", 597.50787, 845.04684, 418.25368, 519.77577, 17.3571, 100.89109],
    ["columnsep, then a later \\columnsep", "article", "twocolumn", "\\usepackage[columnsep=20pt]{geometry}\\geometry{textwidth=20\\columnsep}", 614.295, 794.96999, 400.0, 556.47656, 34.8775, 23.12738],
    ["columnsep beside a margin of it: the class's", "article", "", "\\usepackage[columnsep=20pt,left=2\\columnsep]{geometry}", 614.295, 794.96999, 502.14981, 556.47656, -52.26999, 23.12738],
    ["noheadfoot, then \\footskip and \\headheight: 0", "article", "", "\\usepackage[noheadfoot]{geometry}\\geometry{bottom=2\\footskip,top=2\\headheight}", 614.295, 794.96999, 430.00462, 794.96999, 19.8752, -72.26999],
    ["nomarginpar, then \\marginparwidth: 0", "article", "", "\\usepackage[nomarginpar]{geometry}\\geometry{left=2\\marginparwidth,right=2cm}", 614.295, 794.96999, 557.3895, 556.47656, -72.26999, 23.12738],
    ["nohead, then headsep: the head's height 0", "article", "", "\\usepackage[nohead,headsep=1cm,includehead]{geometry}", 614.295, 794.96999, 430.00462, 528.02382, 19.8752, 51.58012],
    ["headsep, then nohead: 0", "article", "", "\\usepackage[headsep=1cm,nohead,includehead]{geometry}", 614.295, 794.96999, 430.00462, 556.47656, 19.8752, 23.12738],
    ["nohead=false", "article", "", "\\usepackage[nohead=false,includehead]{geometry}", 614.295, 794.96999, 430.00462, 519.47656, 19.8752, 60.12738],
    ["amsart's \\columnwidth: 0 in the preamble", "amsart", "twocolumn", "\\usepackage[left=.1\\columnwidth,right=2cm]{geometry}", 614.295, 794.96999, 557.3895, 556.47656, -72.26999, 23.12738],
    ["amsart's \\linewidth: 0 in the preamble", "amsart", "twocolumn", "\\usepackage[left=.1\\linewidth,right=2cm]{geometry}", 614.295, 794.96999, 557.3895, 556.47656, -72.26999, 23.12738],
    ["amsart's \\hsize: 0 in the preamble", "amsart", "twocolumn", "\\usepackage[left=.1\\hsize,right=2cm]{geometry}", 614.295, 794.96999, 557.3895, 556.47656, -72.26999, 23.12738],
    ["5\\evensidemargin", "article", "", "\\usepackage[textwidth=5\\evensidemargin]{geometry}", 614.295, 794.96999, 310.0, 556.47656, 79.8775, 23.12738],
    ["book's \\evensidemargin", "book", "a4paper", "\\usepackage[left=\\evensidemargin]{geometry}", 597.50787, 845.04684, 446.80621, 591.5302, 6.73001, 29.13666],
    ["a two-sided \\geometry's \\evensidemargin", "article", "", "\\usepackage[twoside,includemp,twocolumn,margin=2cm]{geometry}\\geometry{left=\\evensidemargin}", 614.295, 794.96999, 344.75398, 681.15898, 64.36552, -15.36449],
    ["20\\parindent", "article", "", "\\usepackage[textwidth=20\\parindent]{geometry}", 614.295, 794.96999, 300.0, 556.47656, 84.8775, 23.12738],
    ["20\\parindent in two columns at 11pt", "article", "twocolumn,11pt", "\\usepackage[textwidth=20\\parindent]{geometry}", 614.295, 794.96999, 219.00055, 556.47656, 125.37723, 23.12738],
    ["20\\parindent at 12pt", "article", "12pt", "\\usepackage[textwidth=20\\parindent]{geometry}", 614.295, 794.96999, 352.49634, 556.47656, 58.62933, 23.12738],
    ["20\\parindent in amsart", "amsart", "", "\\usepackage[textwidth=20\\parindent]{geometry}", 614.295, 794.96999, 240.0, 556.47656, 77.448, 23.12738],
    ["20\\parindent in amsbook", "amsbook", "", "\\usepackage[textwidth=20\\parindent]{geometry}", 614.295, 794.96999, 360.0, 556.47656, 29.448, 23.12738],
    ["\\topskip", "article", "", "\\usepackage[top=3\\topskip,bottom=4\\topskip]{geometry}", 614.295, 794.96999, 430.00462, 724.96999, 19.8752, -42.26999],
    ["\\topskip in amsart at 12pt", "amsart", "12pt", "\\usepackage[top=3\\topskip,bottom=4\\topskip]{geometry}", 614.295, 794.96999, 430.00462, 724.96999, 1.44614, -42.26999],
    ["a decimal comma", "article", "", "\\usepackage[textwidth={0,8\\paperwidth},left={1,5cm}]{geometry}", 614.295, 794.96999, 491.43787, 556.47656, -29.59087, 23.12738],
    ["signs", "article", "", "\\usepackage[textwidth=--.8\\paperwidth,left=- -1cm]{geometry}", 614.295, 794.96999, 491.43787, 556.47656, -43.81725, 23.12738],
    ["pass drops its margins", "article", "", "\\usepackage[pass,margin=2cm]{geometry}\\geometry{pass=false,textwidth=300pt}", 614.295, 794.96999, 300.0, 556.47656, 84.8775, 23.12738],
    ["pass keeps the rest", "article", "", "\\usepackage[pass,a4paper,headsep=1cm]{geometry}\\geometry{pass=false,includehead}", 597.50787, 845.04684, 418.25368, 551.07745, 17.3571, 69.5894],
    ["pass keeps the margins before it", "article", "", "\\usepackage[margin=1cm]{geometry}\\geometry{pass}\\geometry{pass=false,right=2cm}", 614.295, 794.96999, 528.93675, 738.0645, -43.81725, -43.81725],
    ["a scale is the body's size from there on", "article", "", "\\usepackage[scale=.5]{geometry}\\geometry{scale=.8,a4paper}", 597.50787, 845.04684, 307.14749, 397.48499, 72.9102, 106.75473],
    ["headsep=2\\headsep: again at the next \\geometry", "article", "", "\\usepackage[headsep=2\\headsep,includehead]{geometry}\\geometry{left=1cm}", 614.295, 794.96999, 493.69707, 444.47656, -43.81725, 135.12738],
    ["reset ends that", "article", "", "\\usepackage[headsep=2\\headsep,includehead]{geometry}\\geometry{reset,includehead,left=1cm}", 614.295, 794.96999, 493.69707, 519.47656, -43.81725, 60.12738],
    ["bindingoffset moves the text", "article", "", "\\usepackage[bindingoffset=1cm]{geometry}", 614.295, 794.96999, 410.08778, 556.47656, 44.05998, 23.12738],
    ["bindingoffset with margins", "article", "twoside", "\\usepackage[margin=2cm,bindingoffset=5mm]{geometry}", 614.295, 794.96999, 486.25763, 681.15898, -1.13812, -15.36449],
    ["bindingoffset given twice: the last", "article", "", "\\usepackage[bindingoffset=1cm]{geometry}\\geometry{left=2cm,bindingoffset=2cm}", 614.295, 794.96999, 416.87473, 556.47656, 41.54102, 23.12738],
    ["a4, then .8 of the paper at each \\geometry: from the class's paper", "article", "", "\\usepackage[a4paper,paperwidth=.8\\paperwidth]{geometry}\\geometry{left=2cm}", 478.00812, 845.04684, 349.40067, 591.5302, -15.36449, 29.13666],
    ["headsep of the paper's width, kept at each later \\geometry", "article", "", "\\usepackage[headsep=.1\\paperwidth]{geometry}\\geometry{left=2cm}\\geometry{top=\\headsep}", 614.295, 794.96999, 465.24431, 638.13937, -15.36449, -10.83675],
    ["headsep=2\\headsep doubles at each later \\geometry", "article", "", "\\usepackage[headsep=2\\headsep]{geometry}\\geometry{left=2cm}\\geometry{top=\\headsep}", 614.295, 794.96999, 465.24431, 599.57262, -15.36449, 27.73001],
    ["scrartcl's paper is a4", "scrartcl", "", "\\usepackage[margin=2cm]{geometry}", 597.50793, 845.04694, 483.69693, null, -15.36449, null],
    ["scrreprt landscape is a4's", "scrreprt", "landscape", "\\usepackage[margin=2cm]{geometry}", 845.04694, 597.50793, 731.23593, null, -15.36449, null],
    ["IEEEtran's landscape option doesn't turn its page", "IEEEtran", "landscape", "\\usepackage[margin=2cm]{geometry}", 614.295, 794.96999, 500.484, null, -15.36449, null],
    ["KOMA's paper=letter", "scrartcl", "paper=letter", "\\usepackage[margin=2cm]{geometry}", 614.295, 794.96999, 500.484, null, -15.36449, null],
    ["KOMA's paper=a5", "scrartcl", "paper=a5", "\\usepackage[margin=2cm]{geometry}", 421.10083, 597.50793, 307.28983, null, -15.36449, null],
    ["KOMA's paper=landscape", "scrartcl", "paper=letter,paper=landscape", "\\usepackage[margin=2cm]{geometry}", 794.96999, 614.295, 681.15898, null, -15.36449, null],
    ["KOMA's paper=landscape, geometry's paper: upright", "scrartcl", "paper=landscape", "\\usepackage[a4paper]{geometry}", 597.50787, 845.04684, 418.25368, null, 17.3571, null],
    ["KOMA's paper=landscape, geometry's letterpaper: upright", "scrartcl", "paper=landscape", "\\usepackage[letterpaper,margin=2cm]{geometry}", 614.295, 794.96999, 500.484, null, -15.36449, null],
    ["KOMA's paper=landscape, geometry's paper and landscape", "scrartcl", "paper=landscape", "\\usepackage[a4paper,landscape]{geometry}", 845.04684, 597.50787, 591.5302, null, 54.48833, null],
    ["KOMA's paper=landscape stays without a paper", "scrartcl", "paper=landscape", "\\usepackage[margin=2cm]{geometry}", 845.04694, 597.50793, 731.23593, null, -15.36449, null],
    ["KOMA's a5, turned; geometry's a4 upright", "scrartcl", "paper=a5,paper=landscape", "\\usepackage[a4paper]{geometry}", 597.50787, 845.04684, 418.25368, null, 17.3571, null],
    ["KOMA's paper=landscape, then \\geometry{a4paper}: upright", "scrartcl", "paper=landscape", "\\usepackage{geometry}\\geometry{a4paper}", 597.50787, 845.04684, 418.25368, null, 17.3571, null],
    ["the option landscape is geometry's too: its paper turned", "scrartcl", "landscape", "\\usepackage[a4paper]{geometry}", 845.04684, 597.50787, 591.5302, null, 54.48833, null],
    ["the option landscape, geometry's letterpaper: turned", "scrartcl", "landscape", "\\usepackage[letterpaper,margin=2cm]{geometry}", 794.96999, 614.295, 681.15898, null, -15.36449, null],
    ["the option a4paper names geometry's paper: upright", "scrartcl", "a4paper,paper=landscape", "\\usepackage[margin=2cm]{geometry}", 597.50787, 845.04684, 483.69687, null, -15.36449, null],
    ["KOMA's paper=portrait over landscape", "scrartcl", "landscape,paper=portrait", "\\usepackage[margin=2cm]{geometry}", 597.50793, 845.04694, 483.69693, null, -15.36449, null],
    ["geometry's landscape turns KOMA's turned page back", "scrartcl", "paper=landscape", "\\usepackage[landscape]{geometry}", 597.50793, 845.04694, 418.25372, null, 17.35712, null],
    ["pass, with a margin given before: the new one kept", "article", "", "\\usepackage[margin=1cm]{geometry}\\geometry{pass,left=3cm}\\geometry{pass=false}", 614.295, 794.96999, 500.484, 738.0645, 13.08827, -43.81725],
    ["reset with pass: the margins before are gone", "article", "", "\\usepackage[margin=1cm]{geometry}\\geometry{reset,pass}\\geometry{pass=false,textwidth=300pt}", 614.295, 794.96999, 300.0, 556.47656, 84.8775, 23.12738],
    ["reset, pass and a margin given before", "article", "", "\\usepackage[margin=1cm]{geometry}\\geometry{reset,pass,margin=2cm}\\geometry{pass=false}", 614.295, 794.96999, 500.484, 681.15898, -15.36449, -15.36449],
    ["pass: headsep=2\\headsep waits, read once", "article", "", "\\usepackage[pass,headsep=2\\headsep]{geometry}\\geometry{pass=false,includehead}", 614.295, 794.96999, 430.00462, 494.47656, 19.8752, 85.12738],
    ["pass: the notes' width waits, read once", "article", "", "\\usepackage[pass,marginparwidth=.5\\marginparwidth]{geometry}\\geometry{pass=false,includemp}", 614.295, 794.96999, 386.50462, 556.47656, 19.8752, 23.12738],
    ["pass puts the registers back to the class's", "article", "", "\\usepackage[headsep=2\\headsep]{geometry}\\geometry{pass}\\geometry{top=\\headsep,pass=false,includehead}", 614.295, 794.96999, 430.00462, 612.57262, 19.8752, 14.73001],
    ["pass drops twoside", "article", "", "\\usepackage[pass,twoside]{geometry}\\geometry{pass=false}", 614.295, 794.96999, 430.00462, 556.47656, 19.8752, 23.12738],
    ["columnsep=2\\columnsep at each \\geometry", "article", "twocolumn", "\\usepackage[columnsep=2\\columnsep]{geometry}\\geometry{a4paper}\\geometry{textwidth=10\\columnsep}", 597.50787, 845.04684, 400.0, 591.5302, 26.48395, 29.13666],
    ["\\evensidemargin on one side, less bindingoffset", "article", "", "\\usepackage[margin=4cm,bindingoffset=1cm]{geometry}\\geometry{top=\\evensidemargin}", 614.295, 794.96999, 358.22021, 639.61794, 69.99377, -30.72896],
    // (paper=a4: TeX's "Package keyval Error: a4 undefined", and the paper as it was)
    ["paper=a4 after a5paper: still a5", "article", "", "\\usepackage[a5paper,paper=a4,margin=2cm]{geometry}", 421.10078, 597.50787, 307.28978, 483.69687, -15.36449, -15.36449],
    ["a4paper=false still names the paper", "article", "", "\\usepackage[a4paper=false,margin=2cm]{geometry}", 597.50787, 845.04684, 483.69687, 731.23584, -15.36449, -15.36449],
  ];
  for (const [what, cls, opt, pre, pw, ph, tw, th, osm, top] of rows) {
    const p = page(pre, cls, opt);
    check(`${what} (TeX: \\textwidth ${tw}pt, \\oddsidemargin ${osm}pt)`, tex(p, { pw, ph, tw, left: IN + osm, top: top == null ? null : IN + top, th }), p);
  }
  check("a class not known here: a factor of its \\textwidth isn't article's", near(page("\\usepackage[textwidth=1.2\\textwidth]{geometry}", "IEEEtran").textwidth, page("\\usepackage{geometry}", "IEEEtran").textwidth), null);
  check("letter ignores twocolumn (TeX: \\textwidth 345pt), acmart too", ["letter", "acmart"].every((c) => near(page("", c, "twocolumn").textwidth, page("", c).textwidth)), null);
  check("KOMA's two columns aren't article's", near(page("", "scrartcl", "10pt,twocolumn,a4paper").textwidth, 345), null);
  { const t = Date.now(), p = page("\\usepackage[left={" + " ".repeat(20000) + "1cm},right=" + "9".repeat(20000) + "x]{geometry}"); check("a length after 20,000 spaces, and 20,000 digits: read once, not again and again", near(p.margins[0], 10) && Date.now() - t < 3000, [p, Date.now() - t]); }
  check("a factor past TeX's largest length is none", near(page("\\usepackage[textwidth=" + "9".repeat(400) + "\\paperwidth]{geometry}").textwidth, 430.00462, 0.01), null);
  check("class options geometry has with a value, given without one: the class's page, no error", near(page("\\usepackage[pass]{geometry}", "article", "margin,papersize").textwidth, 345), null);
  // (the paper alone, w x h in inches, \the\paperwidth and \the\paperheight: geometry's options over the class's own page as
  //  it lies, a named paper upright, one turn at most; the class's papers; macros, \dimexpr, passed options)
  const G = (o) => "\\usepackage[" + o + "]{geometry}", IN2 = "paperwidth=11in,paperheight=8.5in";
  for (const [opt, pre, w, h, unread] of [
    ["a4paper,landscape", G(IN2), 8.5, 11], ["landscape", G(IN2), 11, 8.5], ["", G("landscape," + IN2), 8.5, 11], ["landscape", G("portrait," + IN2), 8.5, 11],
    ["landscape", G("paperwidth=4in"), 4, 8.5], ["landscape", G("paperheight=6in"), 11, 6], ["landscape", G("portrait,paperwidth=5in"), 8.5, 5], ["a4paper,landscape", G("paperwidth=5in"), 11.693, 5],
    ["landscape", G("a5paper,paperwidth=5in"), 8.268, 5], ["landscape", G("paperwidth=5in,a5paper"), 8.268, 5.827], ["landscape", G("papersize={5in,8in}"), 5, 8], ["", G("papersize={5in,8in},landscape"), 8, 5],
    ["landscape", G("a5paper") + "\\geometry{paperwidth=5in}", 8.268, 5], ["", G("paperwidth=5in,paperheight=8in") + "\\geometry{landscape}", 8, 5],
    ["letterpaper,a4paper", "", 8.5, 11], ["a4paper,letterpaper", "", 8.5, 11], ["a5paper,a4paper", "", 5.827, 8.268], ["executivepaper,legalpaper", "", 7.25, 10.5], ["letterpaper,a4paper", G("margin=1in"), 8.268, 11.693],
    ["a4paper", "\\newcommand{\\pw}{8.5in}" + G("paperwidth=\\pw,paperheight=11in"), 8.5, 11], ["a4paper", "\\newcommand{\\pw}{8.5in}" + G("a5paper") + "\\geometry{paperwidth=\\pw,paperheight=11in}", 8.5, 11],
    ["a4paper", G("paperwidth=\\dimexpr8in+0.5in\\relax,paperheight=11in"), 8.5, 11], ["a4paper", G("paperwidth=.5\\paperwidth"), 4.134, 11.693],
    ["a4paper", "\\PassOptionsToPackage{paperwidth=8.5in,paperheight=11in}{geometry}\\usepackage{geometry}", 8.5, 11], ["", "\\PassOptionsToPackage{letterpaper}{geometry}" + G("a5paper"), 5.827, 8.268],
    ["", G("paperwidth=0.9999in,paperheight=2in,margin=.1in"), 0.9999, 2], ["", G("paperwidth=100.0001in,paperheight=9in"), 100.0001, 9],
    ["", "\\newlength{\\pw}\\setlength{\\pw}{5in}" + G("paperwidth=\\pw"), 8.5, 11, true], ["", "\\newlength{\\pw}" + G("paperwidth=\\pw,a5paper"), 5.827, 8.268],
  ]) {
    const p = page(pre, "article", opt), e = w === 0.9999 || w === 100.0001 ? 0.00001 : 0.001;
    check(`the paper of [${opt}] ${pre}: ${w} x ${h} in`, near(p.paper[0] / 25.4, w, e) && near(p.paper[1] / 25.4, h, e) && !!p.unread === !!unread, p);
  }
  // (\paperwidth and \paperheight in geometry's options: in a length of the paper's own, the paper as the options before it
  //  have it, a named one upright; in any other, the paper as it was before that \usepackage or \geometry. pdflatex's
  //  \the\paperwidth, \the\paperheight, \the\textwidth, \oddsidemargin + 1in, \the\textheight, pt)
  for (const [opt, pre, pw, ph, tw, left, th] of [
    ["", "\\usepackage[a4paper,paperwidth=\\dimexpr\\paperwidth+6mm\\relax,paperheight=\\dimexpr\\paperheight+6mm\\relax]{geometry}", 614.58, 862.118, 430.204, 92.188, 603.48],
    ["", "\\usepackage[paperwidth=6in,paperheight=\\paperwidth]{geometry}", 433.62, 433.62, 303.533, 65.044, 303.533],
    ["", "\\usepackage[paperheight=\\paperwidth,paperwidth=6in]{geometry}", 433.62, 614.295, 303.533, 65.044, 430.005],
    ["", "\\usepackage[paperwidth=6in,margin=.1\\paperwidth]{geometry}", 433.62, 794.97, 310.754, 61.433, 672.104],
    ["", "\\usepackage[margin=.1\\paperwidth,paperwidth=6in]{geometry}", 433.62, 794.97, 310.754, 61.433, 672.104],
    ["", "\\usepackage[a5paper,margin=.1\\paperwidth]{geometry}", 421.101, 597.508, 298.234, 61.433, 474.641],
    ["", "\\usepackage[margin=.1\\paperwidth,a5paper]{geometry}", 421.101, 597.508, 298.234, 61.433, 474.641],
    ["", "\\usepackage[a5paper,left=.1\\paperwidth,textwidth=.5\\paperwidth]{geometry}", 421.101, 597.508, 307.147, 61.433, 418.254],
    ["", "\\usepackage[a5paper,landscape,margin=.1\\paperwidth]{geometry}", 597.508, 421.101, 474.641, 61.433, 298.234],
    ["", "\\usepackage[landscape,a5paper,margin=.1\\paperheight]{geometry}", 597.508, 421.101, 438.504, 79.502, 262.097],
    ["", "\\usepackage[a5paper,landscape,paperwidth=\\paperheight]{geometry}", 597.508, 597.508, 418.254, 89.627, 418.254],
    ["", "\\usepackage[landscape,paperwidth=\\paperheight,a5paper]{geometry}", 597.508, 421.101, 418.254, 89.627, 294.769],
    ["", "\\usepackage[papersize={6in,\\paperwidth}]{geometry}", 433.62, 433.62, 303.533, 65.044, 303.533],
    ["", "\\usepackage[papersize={\\paperheight,\\paperwidth}]{geometry}", 794.97, 794.97, 556.477, 119.247, 556.477],
    ["", "\\usepackage[papersize={6in,7in},papersize={\\paperheight,\\paperwidth}]{geometry}", 505.89, 505.89, 354.121, 75.884, 354.121],
    ["", "\\usepackage[paperwidth=6in]{geometry}\\geometry{margin=.1\\paperwidth}", 433.62, 794.97, 346.891, 43.365, 708.241],
    ["", "\\usepackage[margin=1in]{geometry}\\geometry{paperwidth=6in}\\geometry{paperheight=\\paperwidth}", 433.62, 433.62, 289.08, 72.27, 289.08],
    ["", "\\usepackage[a5paper]{geometry}\\geometry{paperheight=\\paperwidth}", 421.101, 421.101, 294.769, 63.166, 294.769],
    ["", "\\usepackage[a5paper]{geometry}\\geometry{landscape}\\geometry{margin=.1\\paperwidth}", 597.508, 421.101, 477.999, 59.754, 301.592],
    ["", "\\usepackage[a5paper,landscape]{geometry}\\geometry{paperwidth=\\paperheight}", 597.508, 597.508, 418.254, 89.627, 418.254],
    ["", "\\usepackage[paperwidth=5in,paperwidth=1.5\\paperwidth]{geometry}", 542.025, 794.97, 379.416, 81.305, 556.477],
    ["", "\\usepackage[a5paper,paperwidth=1.2\\paperwidth,a6paper]{geometry}", 298.754, 421.101, 209.127, 44.814, 294.769],
    ["", "\\usepackage[a6paper,papersize={2\\paperwidth,2\\paperheight}]{geometry}", 597.508, 842.202, 418.254, 89.627, 589.539],
    ["", "\\usepackage[paper=a5paper,margin=.1\\paperwidth]{geometry}", 421.101, 597.508, 298.234, 61.433, 474.641],
    ["", "\\usepackage[paperwidth=5in,a5paper,paperheight=\\paperwidth]{geometry}", 421.101, 421.101, 294.769, 63.166, 294.769],
    ["", "\\usepackage[landscape,margin=.1\\paperwidth]{geometry}", 794.97, 614.295, 672.104, 61.433, 491.429],
    ["", "\\usepackage[landscape,paperheight=\\paperwidth]{geometry}", 614.295, 614.295, 430.005, 92.145, 430.005],
    ["", "\\usepackage[a5paper,reset,margin=.1\\paperwidth]{geometry}", 614.295, 794.97, 491.429, 61.433, 672.104],
    ["", "\\usepackage[landscape]{geometry}\\geometry{margin=.1\\paperwidth}", 794.97, 614.295, 635.966, 79.502, 455.291],
    ["", "\\usepackage[landscape]{geometry}\\geometry{paperheight=\\paperwidth}", 614.295, 614.295, 430.005, 92.145, 430.005],
    ["", "\\usepackage[a5paper,landscape]{geometry}\\geometry{portrait,margin=.1\\paperwidth}", 421.101, 597.508, 301.592, 59.754, 477.999],
    ["", "\\usepackage[a5paper]{geometry}\\geometry{paperwidth=1.5\\paperwidth}\\geometry{margin=.1\\paperwidth}", 631.651, 597.508, 505.313, 63.169, 471.17],
    ["", "\\usepackage[headsep=.05\\paperheight,a5paper,includehead]{geometry}", 421.101, 597.508, 294.769, 63.166, 366.503],
    ["", "\\usepackage[a5paper,textwidth=.5\\paperwidth,paperwidth=1.5\\paperwidth]{geometry}", 631.651, 597.508, 307.147, 162.252, 418.254],
    ["a4paper", "\\usepackage[a4paper,paperwidth=\\dimexpr\\paperwidth+6mm\\relax,paperheight=\\dimexpr\\paperheight+6mm\\relax]{geometry}", 614.58, 862.118, 430.204, 92.188, 603.48],
    ["a4paper", "\\usepackage[paperwidth=6in,paperheight=\\paperwidth]{geometry}", 433.62, 433.62, 303.533, 65.044, 303.533],
    ["a4paper", "\\usepackage[paperheight=\\paperwidth,paperwidth=6in]{geometry}", 433.62, 597.508, 303.533, 65.044, 418.254],
    ["a4paper", "\\usepackage[paperwidth=6in,margin=.1\\paperwidth]{geometry}", 433.62, 845.047, 314.111, 59.754, 725.538],
    ["a4paper", "\\usepackage[margin=.1\\paperwidth,paperwidth=6in]{geometry}", 433.62, 845.047, 314.111, 59.754, 725.538],
    ["a4paper", "\\usepackage[a5paper,margin=.1\\paperwidth]{geometry}", 421.101, 597.508, 301.592, 59.754, 477.999],
    ["a4paper", "\\usepackage[margin=.1\\paperwidth,a5paper]{geometry}", 421.101, 597.508, 301.592, 59.754, 477.999],
    ["a4paper", "\\usepackage[a5paper,left=.1\\paperwidth,textwidth=.5\\paperwidth]{geometry}", 421.101, 597.508, 298.754, 59.754, 418.254],
    ["a4paper", "\\usepackage[a5paper,landscape,margin=.1\\paperwidth]{geometry}", 597.508, 421.101, 477.999, 59.754, 301.592],
    ["a4paper", "\\usepackage[landscape,a5paper,margin=.1\\paperheight]{geometry}", 597.508, 421.101, 428.488, 84.51, 252.081],
    ["a4paper", "\\usepackage[a5paper,landscape,paperwidth=\\paperheight]{geometry}", 597.508, 597.508, 418.254, 89.627, 418.254],
    ["a4paper", "\\usepackage[landscape,paperwidth=\\paperheight,a5paper]{geometry}", 597.508, 421.101, 418.254, 89.627, 294.769],
    ["a4paper", "\\usepackage[papersize={6in,\\paperwidth}]{geometry}", 433.62, 433.62, 303.533, 65.044, 303.533],
    ["a4paper", "\\usepackage[papersize={\\paperheight,\\paperwidth}]{geometry}", 845.047, 845.047, 591.53, 126.758, 591.53],
    ["a4paper", "\\usepackage[papersize={6in,7in},papersize={\\paperheight,\\paperwidth}]{geometry}", 505.89, 505.89, 354.121, 75.884, 354.121],
    ["a4paper", "\\usepackage[paperwidth=6in]{geometry}\\geometry{margin=.1\\paperwidth}", 433.62, 845.047, 346.891, 43.365, 758.318],
    ["a4paper", "\\usepackage[margin=1in]{geometry}\\geometry{paperwidth=6in}\\geometry{paperheight=\\paperwidth}", 433.62, 433.62, 289.08, 72.27, 289.08],
    ["a4paper", "\\usepackage[a5paper]{geometry}\\geometry{paperheight=\\paperwidth}", 421.101, 421.101, 294.769, 63.166, 294.769],
    ["a4paper", "\\usepackage[a5paper]{geometry}\\geometry{landscape}\\geometry{margin=.1\\paperwidth}", 597.508, 421.101, 477.999, 59.754, 301.592],
    ["a4paper", "\\usepackage[a5paper,landscape]{geometry}\\geometry{paperwidth=\\paperheight}", 597.508, 597.508, 418.254, 89.627, 418.254],
    ["a4paper", "\\usepackage[paperwidth=5in,paperwidth=1.5\\paperwidth]{geometry}", 542.025, 845.047, 379.416, 81.305, 591.53],
    ["a4paper", "\\usepackage[a5paper,paperwidth=1.2\\paperwidth,a6paper]{geometry}", 298.754, 421.101, 209.127, 44.814, 294.769],
    ["a4paper", "\\usepackage[a6paper,papersize={2\\paperwidth,2\\paperheight}]{geometry}", 597.508, 842.202, 418.254, 89.627, 589.539],
    ["a4paper", "\\usepackage[paper=a5paper,margin=.1\\paperwidth]{geometry}", 421.101, 597.508, 301.592, 59.754, 477.999],
    ["a4paper", "\\usepackage[paperwidth=5in,a5paper,paperheight=\\paperwidth]{geometry}", 421.101, 421.101, 294.769, 63.166, 294.769],
    ["a4paper", "\\usepackage[landscape,margin=.1\\paperwidth]{geometry}", 845.047, 597.508, 725.538, 59.754, 477.999],
    ["a4paper", "\\usepackage[landscape,paperheight=\\paperwidth]{geometry}", 597.508, 597.508, 418.254, 89.627, 418.254],
    ["a4paper", "\\usepackage[a5paper,reset,margin=.1\\paperwidth]{geometry}", 597.508, 845.047, 477.999, 59.754, 725.538],
    ["a4paper", "\\usepackage[landscape]{geometry}\\geometry{margin=.1\\paperwidth}", 845.047, 597.508, 676.027, 84.51, 428.488],
    ["a4paper", "\\usepackage[landscape]{geometry}\\geometry{paperheight=\\paperwidth}", 597.508, 597.508, 418.254, 89.627, 418.254],
    ["a4paper", "\\usepackage[a5paper,landscape]{geometry}\\geometry{portrait,margin=.1\\paperwidth}", 421.101, 597.508, 301.592, 59.754, 477.999],
    ["a4paper", "\\usepackage[a5paper]{geometry}\\geometry{paperwidth=1.5\\paperwidth}\\geometry{margin=.1\\paperwidth}", 631.651, 597.508, 505.313, 63.169, 471.17],
    ["a4paper", "\\usepackage[headsep=.05\\paperheight,a5paper,includehead]{geometry}", 421.101, 597.508, 294.769, 63.166, 363.999],
    ["a4paper", "\\usepackage[a5paper,textwidth=.5\\paperwidth,paperwidth=1.5\\paperwidth]{geometry}", 631.651, 597.508, 298.754, 166.449, 418.254],
    ["landscape", "\\usepackage[a4paper,paperwidth=\\dimexpr\\paperwidth+6mm\\relax,paperheight=\\dimexpr\\paperheight+6mm\\relax]{geometry}", 862.118, 614.58, 603.48, 129.319, 430.204],
    ["landscape", "\\usepackage[paperwidth=6in,paperheight=\\paperwidth]{geometry}", 433.62, 433.62, 303.533, 65.044, 303.533],
    ["landscape", "\\usepackage[paperheight=\\paperwidth,paperwidth=6in]{geometry}", 433.62, 794.97, 303.533, 65.044, 556.477],
    ["landscape", "\\usepackage[paperwidth=6in,margin=.1\\paperwidth]{geometry}", 433.62, 614.295, 274.616, 79.502, 455.291],
    ["landscape", "\\usepackage[margin=.1\\paperwidth,paperwidth=6in]{geometry}", 433.62, 614.295, 274.616, 79.502, 455.291],
    ["landscape", "\\usepackage[a5paper,margin=.1\\paperwidth]{geometry}", 597.508, 421.101, 438.504, 79.502, 262.097],
    ["landscape", "\\usepackage[margin=.1\\paperwidth,a5paper]{geometry}", 597.508, 421.101, 438.504, 79.502, 262.097],
    ["landscape", "\\usepackage[a5paper,left=.1\\paperwidth,textwidth=.5\\paperwidth]{geometry}", 597.508, 421.101, 397.485, 79.502, 294.769],
    ["landscape", "\\usepackage[a5paper,landscape,margin=.1\\paperwidth]{geometry}", 597.508, 421.101, 438.504, 79.502, 262.097],
    ["landscape", "\\usepackage[landscape,a5paper,margin=.1\\paperheight]{geometry}", 597.508, 421.101, 474.641, 61.433, 298.234],
    ["landscape", "\\usepackage[a5paper,landscape,paperwidth=\\paperheight]{geometry}", 597.508, 597.508, 418.254, 89.627, 418.254],
    ["landscape", "\\usepackage[landscape,paperwidth=\\paperheight,a5paper]{geometry}", 597.508, 421.101, 418.254, 89.627, 294.769],
    ["landscape", "\\usepackage[papersize={6in,\\paperwidth}]{geometry}", 433.62, 433.62, 303.533, 65.044, 303.533],
    ["landscape", "\\usepackage[papersize={\\paperheight,\\paperwidth}]{geometry}", 614.295, 614.295, 430.005, 92.145, 430.005],
    ["landscape", "\\usepackage[papersize={6in,7in},papersize={\\paperheight,\\paperwidth}]{geometry}", 505.89, 505.89, 354.121, 75.884, 354.121],
    ["landscape", "\\usepackage[paperwidth=6in]{geometry}\\geometry{margin=.1\\paperwidth}", 433.62, 614.295, 346.891, 43.365, 527.566],
    ["landscape", "\\usepackage[margin=1in]{geometry}\\geometry{paperwidth=6in}\\geometry{paperheight=\\paperwidth}", 433.62, 433.62, 289.08, 72.27, 289.08],
    ["landscape", "\\usepackage[a5paper]{geometry}\\geometry{paperheight=\\paperwidth}", 421.101, 421.101, 294.769, 63.166, 294.769],
    ["landscape", "\\usepackage[a5paper]{geometry}\\geometry{landscape}\\geometry{margin=.1\\paperwidth}", 597.508, 421.101, 477.999, 59.754, 301.592],
    ["landscape", "\\usepackage[a5paper,landscape]{geometry}\\geometry{paperwidth=\\paperheight}", 597.508, 597.508, 418.254, 89.627, 418.254],
    ["landscape", "\\usepackage[paperwidth=5in,paperwidth=1.5\\paperwidth]{geometry}", 542.025, 614.295, 379.416, 81.305, 430.005],
    ["landscape", "\\usepackage[a5paper,paperwidth=1.2\\paperwidth,a6paper]{geometry}", 421.101, 298.754, 294.769, 63.166, 209.127],
    ["landscape", "\\usepackage[a6paper,papersize={2\\paperwidth,2\\paperheight}]{geometry}", 842.202, 597.508, 589.539, 126.332, 418.254],
    ["landscape", "\\usepackage[paper=a5paper,margin=.1\\paperwidth]{geometry}", 597.508, 421.101, 438.504, 79.502, 262.097],
    ["landscape", "\\usepackage[paperwidth=5in,a5paper,paperheight=\\paperwidth]{geometry}", 421.101, 421.101, 294.769, 63.166, 294.769],
    ["landscape", "\\usepackage[landscape,margin=.1\\paperwidth]{geometry}", 794.97, 614.295, 635.966, 79.502, 455.291],
    ["landscape", "\\usepackage[landscape,paperheight=\\paperwidth]{geometry}", 794.97, 794.97, 556.477, 119.247, 556.477],
    ["landscape", "\\usepackage[a5paper,reset,margin=.1\\paperwidth]{geometry}", 794.97, 614.295, 635.966, 79.502, 455.291],
    ["landscape", "\\usepackage[landscape]{geometry}\\geometry{margin=.1\\paperwidth}", 794.97, 614.295, 635.966, 79.502, 455.291],
    ["landscape", "\\usepackage[landscape]{geometry}\\geometry{paperheight=\\paperwidth}", 794.97, 794.97, 556.477, 119.247, 556.477],
    ["landscape", "\\usepackage[a5paper,landscape]{geometry}\\geometry{portrait,margin=.1\\paperwidth}", 421.101, 597.508, 301.592, 59.754, 477.999],
    ["landscape", "\\usepackage[a5paper]{geometry}\\geometry{paperwidth=1.5\\paperwidth}\\geometry{margin=.1\\paperwidth}", 597.508, 631.651, 477.999, 59.754, 512.142],
    ["landscape", "\\usepackage[headsep=.05\\paperheight,a5paper,includehead]{geometry}", 597.508, 421.101, 418.254, 89.627, 252.053],
    ["landscape", "\\usepackage[a5paper,textwidth=.5\\paperwidth,paperwidth=1.5\\paperwidth]{geometry}", 597.508, 631.651, 397.485, 100.011, 442.154],
  ]) {
    const p = page(pre, "article", opt);
    check(`the paper's own lengths, [${opt}] ${pre}`, p && [[p.paper[0] * MM, pw], [p.paper[1] * MM, ph], [p.textwidth, tw], [p.margins[0] * MM, left], [(p.paper[1] - p.margins[2] - p.margins[3]) * MM, th]].every(([a, b]) => near(a, b, 0.045)), { p, want: [pw, ph, tw, left, th] });
  }
  // (a document's own \geometry, without the package, its own: TeX shows "Type: Euclidean")
  const own = new Engine().update("\\documentclass{article}\\newcommand{\\geometry}[1]{Type: #1}\\begin{document}\\geometry{Euclidean}\\end{document}");
  check("a document's own \\geometry, without the package: its own command", own.chunks.join("").includes("Type: Euclidean") && near(own.page.textwidth, 345), own.chunks.join("").slice(0, 300));
  check("an option geometry doesn't know: paper=a4 (not a4paper) is no paper", near(page("\\usepackage[paper=a4]{geometry}").paper[0], 215.9), null);
}

// ---- the result: in the reply, null for beamer, and what the page's width is drawn from
{
  check("beamer: no page (its slides are its own)", page("", "beamer") === null, null);
  const r = new Engine().update("\\documentclass[a4paper]{article}\\usepackage[hmargin=3cm]{geometry}\\begin{document}x\\end{document}");
  const rep = previewResult(r, "");
  check("the worker's reply has the page", rep.page && near(rep.page.paper[0], 210) && near(rep.page.textwidth, A4[0] - 2 * 30 * MM, 0.01), rep.page);
  check("an ordinary document's page: its width the class's own (the preview's usual width)", (() => { const p = page(""); return p.textwidth === p.base; })(), null);
  check("an ordinary two-column page: its width the class's own too (one column drawn, not wider)", ["twocolumn", "twocolumn,a4paper", "twocolumn,11pt"].every((o) => { const p = page("", "article", o); return p.textwidth === p.base; }) && (() => { const p = page("", "amsart", "twocolumn"); return p.textwidth === p.base; })(), null);
  // (\\dimexpr's signs, pdfLaTeX's: a minus of a minus is a sum)
  for (const [o, w] of [["5in--1in", 433.62], ["5in - - 1in", 433.62], ["5in+-1in", 289.08], ["-1in+6in", 361.35], ["5in-+-1in", 433.62], [".5\\paperheight+1in", 469.755]]) {
    const p = page(`\\usepackage[paperwidth=\\dimexpr ${o}\\relax]{geometry}`); check("\\dimexpr " + o, near(p.paper[0], w / MM) && !p.unread, p.paper);
  }
  // (a long run of signs costs its length; a paper named as an object's own method is no paper; \\geometry's options aren't
  //  a macro's text (pdfLaTeX: undefined key), a macro in a value is read)
  { const t = Date.now(), p = page("\\usepackage[left=\\dimexpr " + "+".repeat(60000) + "\\relax]{geometry}"); check("60,000 signs in a \\dimexpr take under 2 s", p && Date.now() - t < 2000, Date.now() - t); }
  for (const o of ["constructorpaper", "paper=constructorpaper"]) check("geometry's " + o + ": Letter still", near(page(`\\usepackage[${o}]{geometry}`).paper[0], 215.9), null);
  check("\\geometry{\\opts}: not read", near(page("\\newcommand{\\opts}{a4paper,margin=2cm}\\usepackage{geometry}\\geometry{\\opts}").paper[0], 215.9), null);
  check("\\geometry{paperwidth=\\pw}: read", near(page("\\newcommand{\\pw}{5in}\\usepackage{geometry}\\geometry{paperwidth=\\pw}").paper[0], 127), null);
  // (the other classes' papers, pdfLaTeX's: [given, article, memoir and REVTeX, IEEEtran and mnras])
  for (const [o, a, m, i] of [["letterpaper,a4paper", 215.9, 210, 210], ["a4paper,letterpaper", 215.9, 215.9, 210], ["a5paper,a4paper", 148, 210, 210], ["a4paper,a5paper", 148, 148, 210]])
    for (const [cls, w] of [["article", a], ["elsarticle", a], ["memoir", m], ["revtex4-2", m], ["IEEEtran", i], ["mnras", i], ["tufte-handout", i]]) { const p = page("", cls, o); check(`${cls}[${o}]`, near(p.paper[0], w), p.paper); }
  // (KOMA's papers, pdfLaTeX's: the last a4paper, a5paper or b5paper given wins, else the last paper given)
  for (const [o, w, h] of [["a4paper,legalpaper", 210, 297], ["letterpaper,a5paper", 148, 210], ["a5paper,b5paper", 176, 250], ["b5paper,a5paper", 148, 210], ["legalpaper,letterpaper", 215.9, 279.4], ["letterpaper,legalpaper", 215.9, 355.6],
    ["a4paper,paper=letter", 210, 297], ["paper=a5,letterpaper", 215.9, 279.4], ["letterpaper,paper=a5", 148, 210], ["legalpaper,paper=letter", 215.9, 279.4], ["paper=constructor", 210, 297]]) {
    const p = page("", "scrartcl", o); check("scrartcl's paper: " + o, near(p.paper[0], w) && near(p.paper[1], h), p.paper);
  }
  check("pageOf: an unknown class is the article's", near(pageOf("someclass", "11pt", null).textwidth, 360), null);
}

const failed = results.filter(([, ok]) => !ok);
console.log(failed.length ? `FAIL: ${failed.length} of ${results.length}` : `ok: the document's page (paper, text width, margins), ${results.length} checks`);
if (failed.length) process.exit(1);
