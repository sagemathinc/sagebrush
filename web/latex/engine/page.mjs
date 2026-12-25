// The page a document asks for: its paper, its text block and its font size, from the class's options and geometry's
// (\usepackage[...]{geometry}, \geometry{...} in the preamble); render.mjs gives it as the result's page. Every rule
// here was fitted to TeX Live's output (\the\textwidth, \the\paperwidth, \oddsidemargin, ... of small documents; the
// classes and geometry are LPPL: their documentation and output only). Main group: every document needs its page
// before the first paint; geometry's options are a lazy chunk's (engine/geometry.mjs).
//   page: { paper: [w, h] in mm, margins: [left, right, top, bottom] in mm (the text block's edges on the first, odd,
//   page; heads, feet and marginal notes outside it), textwidth in pt (TeX's pt, 72.27 to the inch), ptsize in pt (the
//   class's 10pt, 11pt, ...), base in pt (the class's own text width at that size on letter paper: what the preview's
//   usual width stands for) }
const IN = 72.27, MM = IN / 25.4;
// (the classes' papers in mm: a4paper, a5paper, b5paper, letterpaper, legalpaper, executivepaper)
const PAPER = { letter: [215.9, 279.4], legal: [215.9, 355.6], executive: [184.15, 266.7], a4: [210, 297], a5: [148, 210], b5: [176, 250] };
const AMS = /^ams(art|proc|book)$/;

/** The page of a document of class cls with the class options clsOpt, and geometry's options (one string per
 * \usepackage{geometry} or \geometry, in order), or null without geometry. */
export function pageOf(cls, clsOpt, geom, geometry = null) {
  const ams = AMS.test(cls), co = String(clsOpt || "").split(",").map((x) => x.trim());
  const papers = new Set(), scr = /^scr/.test(cls), last = /^(scr|memoir|revtex|aastex)/.test(cls); let iso;
  let pt = 10, paper = scr ? "a4" : "letter", land = false, two = false, side2 = ams || /^(book|amsbook)$/.test(cls);
  for (let o of co) {
    let m;
    // (KOMA's own: paper=letter, paper=landscape, paper=portrait)
    if (scr && (m = /^paper=(\w+)$/.exec(o))) { if (m[1] === "portrait") land = false; o = m[1] === "landscape" ? m[1] : (Object.hasOwn(PAPER, m[1]) && (paper = m[1]), ""); }
    if ((m = /^(\d+)pt$/.exec(o))) pt = +m[1];
    // (the AMS classes know a4paper and letterpaper only: another leaves their page Letter)
    else if ((m = /^(a4|a5|b5|letter|legal|executive)paper$/.exec(o)) && (!ams || /^(a4|letter)$/.test(m[1]))) scr && /\d/.test(m[1]) ? iso = m[1] : last ? paper = m[1] : papers.add(m[1]);
    else if (o === "landscape") land = true;
    // (over onecolumn, whichever comes first; not KOMA's classes or llncs, whose two columns are their own, nor letter and acmart, which have none)
    else if (o === "twocolumn") two = !/^(scr|llncs|letter|acmart)/.test(cls);
    else if (o === "twoside") side2 = true; else if (o === "oneside") side2 = false;
  }
  // (of several papers the last the class declares, in whatever order they are given: letterpaper,a4paper is Letter;
  //  KOMA's: the last a4paper, a5paper or b5paper given, else the last paper given; memoir's and REVTeX's: the last
  //  given; IEEEtran's, mnras's and Tufte's: a4paper, given anywhere)
  if (/^(IEEEtran|mnras|tufte)/.test(cls) && papers.has("a4")) paper = "a4";
  else paper = ["a4", "a5", "b5", "letter", "legal", "executive"].findLast((x) => papers.has(x)) ?? iso ?? paper;
  const base = ams ? 360 : ({ 10: 345, 11: 360, 12: 390 }[pt] ?? 345);
  // (the class's head, foot and marginal notes, in pt: [headheight, headsep, footskip, marginparsep])
  const bk = /^book$/.test(cls), k = pt - 10;
  const hf = ams ? [8, 14, /^amsbook$/.test(cls) ? 18 : 12, 11] : bk ? [12, [18.06749, 19.8738, 19.8738][k] ?? 19.8738, [25.29494, 27.46295, 30][k] ?? 30, two ? 10 : 7] : [12, 25, 30, pt === 10 && !two ? 11 : 10];
  let [pw, ph] = PAPER[paper].map((x) => x * MM);
  if (land && cls !== "IEEEtran") [pw, ph] = [ph, pw];   // (IEEEtran's own page stays upright)
  // ---- the class's own layout: article, report and book (and a class not known here, as article): the width the
  //  size's, no wider than the paper less 2in (in two columns, twice the size's); the height whole lines less 3.5in, and the
  //  first line's; the odd page's margin half the rest (one-sided) or 2/5 of it (two-sided), less 1in; head and foot
  //  shared above and below; each to whole points, as TeX's values are. AMS: 360pt wide, centred, in two columns too.
  const cw = (w) => ams ? 360 : Math.min(two ? 2 * base : base, Math.trunc(w - 2 * IN));
  const mpw = (w, tw, s2) => ams ? 90 : Math.min(144, Math.trunc((s2 ? 0.6 : 0.5) * (w - tw) - hf[3] - (s2 ? 0.4 : 0.8) * IN));
  // (the class's marginal note width, set on its own paper: geometry's includemp counts it)
  const cpw = pw, cs2 = side2;
  let tw = cw(pw), left, th, top;
  if (ams) { th = paper === "a4" && !land ? 632 : 584; left = (pw - 360) / 2; top = (ph - th) / 2 + 11; }
  else {
    const bs = { 10: 12, 11: 13.6, 12: 14.5 }[pt] ?? 12;
    th = Math.floor((ph - 3.5 * IN) / bs + 1e-9) * bs + pt;
    left = IN + Math.trunc((side2 ? 0.4 : 0.5) * (pw - tw) - IN);
    top = IN + Math.trunc((ph - 2 * IN - th - hf[0] - hf[1] - hf[2]) / 2) + hf[0] + hf[1];
  }
  // (geometry's options: its chunk's (engine/geometry.mjs), installed by render.mjs; until it is, the class's page;
  //  the option landscape is geometry's too, KOMA's paper=landscape the class's alone: a paper named to geometry stands upright)
  const g = geom && geometry ? geometry({ geom, co, pt, hf, land: co.includes("landscape"), side2, par: cls === "amsart" ? 12 : 18, known: ams || /^(article|report|book)$/.test(cls), pw, ph, tw, left, th, top, mp: () => mpw(cpw, cw(cpw), cs2) }) : null;
  if (g) ({ pw, ph, tw, left, th, top } = g);
  // (the paper to 0.0001 mm, for its size's limits; unread: it has a length geometry's chunk couldn't read)
  const mm = (x) => Math.round((x / MM) * 100) / 100;
  return { paper: [pw, ph].map((x) => Math.round((x / MM) * 1e4) / 1e4), ...(g?.unread ? { unread: true } : {}), margins: [mm(left), mm(pw - left - tw), mm(top), mm(ph - top - th)], textwidth: Math.round(tw * 1000) / 1000, ptsize: pt, base: two ? cw(cpw) : base };
}
