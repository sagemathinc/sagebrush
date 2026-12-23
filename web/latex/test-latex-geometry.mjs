// ci: checks.3 order=162 runner=bun
// (checks.3 with the other latex suites; no browser and no build output needed, a second)
// The page a document asks for (engine/page.mjs, the render's page): its paper, text width and margins from the class's
// options and geometry's. Each row is a minimal synthetic document, and its numbers are TeX Live's output for the same
// document: \the\textwidth, \the\paperwidth, and \oddsidemargin and \topmargin plus 1in and the head (the classes and
// geometry are LPPL, so only their documentation and output are used). Each row failed before this: the render had no
// page, a4paper and geometry were dropped, and the preview's page was always Letter at one width.
//   bun web/latex/test-latex-geometry.mjs
import katex from "katex";
import { setKatex, installTables, installGeometry } from "./engine/render.mjs";
installTables(await import("./engine/tables.mjs"));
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
    ["a4paper=false still names the paper", "article", "", "\\usepackage[a4paper=false,margin=2cm]{geometry}", 597.50787, 845.04684, 483.69687, 731.23584, -15.36449, -15.36449],
  ];
  for (const [what, cls, opt, pre, pw, ph, tw, th, osm, top] of rows) {
    const p = page(pre, cls, opt);
    check(`${what} (TeX: \\textwidth ${tw}pt, \\oddsidemargin ${osm}pt)`, tex(p, { pw, ph, tw, left: IN + osm, top: IN + top, th }), p);
  }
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
  check("pageOf: an unknown class is the article's", near(pageOf("someclass", "11pt", null).textwidth, 360), null);
}

const failed = results.filter(([, ok]) => !ok);
console.log(failed.length ? `FAIL: ${failed.length} of ${results.length}` : `ok: the document's page (paper, text width, margins), ${results.length} checks`);
if (failed.length) process.exit(1);
