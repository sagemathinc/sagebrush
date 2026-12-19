// The page a document asks for: its paper, its text block and its font size, from the class's options and geometry's
// (\usepackage[...]{geometry}, \geometry{...}); render.mjs gives it as the result's page. Every number here was read
// from TeX Live's output (\the\textwidth, \the\paperwidth, ... of small documents; the classes and geometry are LPPL:
// their documentation and output only). Main group, not a lazy chunk: every document needs its page before the first
// paint.
//   page: { paper: [w, h] in mm, margins: [left, right, top, bottom] in mm (the text block's edges on the first, odd,
//   page; heads and feet outside it), textwidth in pt (TeX's pt, 72.27 to the inch), ptsize in pt (the class's 10pt,
//   11pt, ...), base in pt (the class's own text width at that size on letter paper: what the preview's usual width
//   stands for) }
const IN = 72.27, MM = IN / 25.4;
// (papers in mm: the classes' a4paper, a5paper, b5paper, letterpaper, legalpaper, executivepaper; geometry's too, and
//  its a0-a6, b0-b6)
const PAPER = { letter: [215.9, 279.4], legal: [215.9, 355.6], executive: [184.15, 266.7], a0: [841, 1189], a1: [594, 841], a2: [420, 594], a3: [297, 420], a4: [210, 297], a5: [148, 210], a6: [105, 148], b0: [1000, 1414], b1: [707, 1000], b2: [500, 707], b3: [353, 500], b4: [250, 353], b5: [176, 250], b6: [125, 176] };
const CLASS_PAPERS = /^(a4|a5|b5|letter|legal|executive)$/;
// (a length in pt: TeX's units; em and ex the class font's (cmr's quad and x-height at 10, 11, 12pt))
const UNIT = { pt: 1, mm: MM, cm: 10 * MM, in: IN, bp: IN / 72, pc: 12, dd: 1238 / 1157, cc: 12 * 1238 / 1157, sp: 1 / 65536 };
const QUAD = { 10: 10, 11: 10.95, 12: 11.74988 };
function len(s, pt) {
  const m = /^\s*(-?[\d.]+)\s*(pt|mm|cm|in|bp|pc|dd|cc|sp|em|ex)\s*$/.exec(s ?? "");
  if (!m) return null;
  const q = QUAD[pt] ?? pt;
  return +m[1] * (m[2] === "em" ? q : m[2] === "ex" ? q * 0.43 : UNIT[m[2]]);
}
// (key=value options; a braced value's braces dropped: hmargin={2cm,3cm})
function keyvals(s) {
  const out = [], parts = []; let d = 0, cur = "";
  for (const c of s) { if (c === "{") d++; else if (c === "}") d--; if (c === "," && d === 0) { parts.push(cur); cur = ""; } else cur += c; }
  parts.push(cur);
  for (const p of parts) { const i = p.indexOf("="); const k = (i < 0 ? p : p.slice(0, i)).trim(); if (k) out.push([k, i < 0 ? null : p.slice(i + 1).trim().replace(/^\{([^]*)\}$/, "$1")]); }
  return out;
}
const pair = (v) => (v ?? "").split(",").map((x) => x.trim());
const ratio = (v) => { const m = /^\s*([\d.]+)\s*:\s*([\d.]+)\s*$/.exec(v ?? ""); return m && +m[1] + +m[2] > 0 ? +m[1] / (+m[1] + +m[2]) : null; };

// (the class's layout without geometry, as TeX gives it: [textwidth, left, textheight, top] in pt, left and top the text
//  block's edges)
function classLayout(cls, pt, pw, ph, paper, land) {
  if (/^ams(art|proc)$/.test(cls)) {
    const th = paper === "a4" && !land ? 632 : 584;
    return [360, (pw - 360) / 2, th, (ph - th) / 2 + 11];
  }
  // (article, report and book (and a class not known here, as article): the width the size's, no wider than the paper
  //  less 2in; the height whole lines less 3.5in, and the first line's; centred, the head's 37pt and foot's 30pt above
  //  and below; to whole points, as TeX's values are)
  const tw = Math.min({ 10: 345, 11: 360, 12: 390 }[pt] ?? 345, Math.floor(pw - 2 * IN));
  const bs = { 10: 12, 11: 13.6, 12: 14.5 }[pt] ?? 12;
  const th = Math.floor((ph - 3.5 * IN) / bs + 1e-9) * bs + pt;
  let left = IN + Math.floor((pw - tw) / 2 - IN), top = IN + Math.floor((ph - 2 * IN - th - 67) / 2) + 37;
  // (book: two-sided, its odd pages' margins its own, on letter and a4)
  const bk = /^book$/.test(cls) && !land && { letter: [[35, 22, 18.06749], [29, 24, 19.8738], [17, 20, 19.8738]], a4: [[28, 23, 18.06749], [22, 22, 19.8738], [10, 23, 19.8738]] }[paper]?.[pt - 10];
  if (bk) { left = IN + bk[0]; top = IN + bk[1] + 12 + bk[2]; }
  return [tw, left, th, top];
}

/** The page of a document of class cls with the class options clsOpt, and geometry's options (one string per
 * \usepackage{geometry} or \geometry, in order), or null without geometry. */
export function pageOf(cls, clsOpt, geom) {
  const co = String(clsOpt || "").split(",").map((x) => x.trim());
  let pt = 10, paper = "letter", land = false, two = /^(book|amsbook)$/.test(cls);
  for (const o of co) {
    let m;
    if ((m = /^(\d+)pt$/.exec(o))) pt = +m[1];
    else if ((m = /^(\w+)paper$/.exec(o)) && CLASS_PAPERS.test(m[1])) paper = m[1];
    else if (o === "landscape") land = true;
    else if (o === "twoside") two = true; else if (o === "oneside") two = false;
  }
  const base = /^ams(art|proc)$/.test(cls) ? 360 : ({ 10: 345, 11: 360, 12: 390 }[pt] ?? 345);
  const g = geom ? keyvals(geom.join(",")) : null;
  if (g && g.some(([k]) => k === "pass")) return pageOf(cls, clsOpt, null);
  // (geometry's paper: its options, after the class's (a global option is geometry's too))
  let size = PAPER[paper].map((x) => x * MM);
  if (g) for (const [k, v] of g) {
    let m;
    if (v == null && (m = /^(\w+)paper$/.exec(k)) && PAPER[m[1]]) size = PAPER[m[1]].map((x) => x * MM);
    else if ((k === "paper" || k === "papername") && PAPER[String(v).replace(/paper$/, "")]) size = PAPER[String(v).replace(/paper$/, "")].map((x) => x * MM);
    else if (k === "paperwidth") size = [len(v, pt) ?? size[0], size[1]];
    else if (k === "paperheight") size = [size[0], len(v, pt) ?? size[1]];
    else if (k === "papersize") { const [w, h] = pair(v).map((x) => len(x, pt)); if (w && h) size = [w, h]; }
    else if (k === "landscape" && v == null) land = true; else if (k === "portrait" && v == null) land = false;
    else if (k === "twoside" && v == null) two = true;
  }
  const [pw, ph] = land ? [size[1], size[0]] : size;
  let [tw, left, th, top] = classLayout(cls, pt, pw, ph, paper, land);
  if (g) {
    // (geometry: each side's margins and body, given or not; what's missing from its scale (0.7) and ratio (1:1 across,
    //  2:3 for two-sided and down), as TeX's output has it: given one margin and no body, the other is the scale's
    //  margin times the ratio's first part)
    const o = {}; for (const [k, v] of g) o[k] = v;
    const L = (v) => (v == null ? null : len(v, pt));
    const hm = pair(o.hmargin), vm = pair(o.vmargin), tot = pair(o.total ?? o.body);
    const side = (paperLen, a, b, w, scale, r, given) => {
      const s = +(scale ?? o.scale) || 0.7;
      // (a ratio given and one margin: the other from it)
      if (given != null && w == null && (a == null) !== (b == null)) { if (a == null) a = b * given / (1 - given); else b = a * (1 - given) / given; }
      if (w == null) w = a != null && b != null ? paperLen - a - b : a == null && b == null ? s * paperLen : paperLen - (a ?? b) - (1 - s) * paperLen * r;
      if (a == null && b == null) a = (paperLen - w) * r;
      else if (a == null) a = paperLen - w - b;
      return [w, a];
    };
    const hg = ratio(o.hmarginratio), vg = ratio(o.vmarginratio), hr = hg ?? (two ? 0.4 : 0.5), vr = vg ?? 0.4;
    const lft = L(o.left ?? o.lmargin ?? o.inner ?? (o.hmargin != null ? hm[0] : o.margin != null ? pair(o.margin)[0] : null));
    const rgt = L(o.right ?? o.rmargin ?? o.outer ?? (o.hmargin != null ? hm[1] ?? hm[0] : o.margin != null ? pair(o.margin)[0] : null));
    const tp = L(o.top ?? o.tmargin ?? (o.vmargin != null ? vm[0] : o.margin != null ? pair(o.margin)[1] ?? pair(o.margin)[0] : null));
    const bt = L(o.bottom ?? o.bmargin ?? (o.vmargin != null ? vm[1] ?? vm[0] : o.margin != null ? pair(o.margin)[1] ?? pair(o.margin)[0] : null));
    const wd = L(o.textwidth ?? o.width ?? (o.total ?? o.body ? tot[0] : null)), ht = L(o.textheight ?? o.height ?? (o.total ?? o.body ? tot[1] : null));
    const hs = o.hscale ?? null, vs = o.vscale ?? null;
    [tw, left] = side(pw, lft, rgt, wd, hs, hr, hg);
    [th, top] = side(ph, tp, bt, ht, vs, vr, vg);
    // (includehead, includefoot: the margins measured to the head's top and the foot's bottom; the class's head and foot)
    const ams = /^ams(art|proc)$/.test(cls), inc = (k) => k in o && o[k] !== "false";
    const head = (L(o.headheight) ?? (ams ? 8 : 12)) + (L(o.headsep) ?? (ams ? 14 : 25)), foot = L(o.footskip) ?? (ams ? 12 : 30);
    if (inc("includehead") || inc("includeheadfoot") || inc("includeall")) { top += head; th -= head; }
    if (inc("includefoot") || inc("includeheadfoot") || inc("includeall")) th -= foot;
  }
  const mm = (x) => Math.round((x / MM) * 100) / 100;
  return { paper: [mm(pw), mm(ph)], margins: [mm(left), mm(pw - left - tw), mm(top), mm(ph - top - th)], textwidth: Math.round(tw * 1000) / 1000, ptsize: pt, base };
}
