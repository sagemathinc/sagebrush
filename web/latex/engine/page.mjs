// The page a document asks for: its paper, its text block and its font size, from the class's options and geometry's
// (\usepackage[...]{geometry}, \geometry{...} in the preamble); render.mjs gives it as the result's page. Every rule
// here was fitted to TeX Live's output (\the\textwidth, \the\paperwidth, \oddsidemargin, ... of small documents; the
// classes and geometry are LPPL: their documentation and output only). Main group, not a lazy chunk: every document
// needs its page before the first paint.
//   page: { paper: [w, h] in mm, margins: [left, right, top, bottom] in mm (the text block's edges on the first, odd,
//   page; heads, feet and marginal notes outside it), textwidth in pt (TeX's pt, 72.27 to the inch), ptsize in pt (the
//   class's 10pt, 11pt, ...), base in pt (the class's own text width at that size on letter paper: what the preview's
//   usual width stands for) }
const IN = 72.27, MM = IN / 25.4;
// (papers in mm: the classes' a4paper, a5paper, b5paper, letterpaper, legalpaper, executivepaper; geometry's too, and
//  its a0-a6, b0-b6)
const PAPER = { letter: [215.9, 279.4], legal: [215.9, 355.6], executive: [184.15, 266.7], a0: [841, 1189], a1: [594, 841], a2: [420, 594], a3: [297, 420], a4: [210, 297], a5: [148, 210], a6: [105, 148], b0: [1000, 1414], b1: [707, 1000], b2: [500, 707], b3: [353, 500], b4: [250, 353], b5: [176, 250], b6: [125, 176] };
// (a length in pt: TeX's units, any case, a sign allowed; em and ex the class font's (cmr's quad and x-height at 10, 11,
//  12pt))
const UNIT = { pt: 1, mm: MM, cm: 10 * MM, in: IN, bp: IN / 72, pc: 12, dd: 1238 / 1157, cc: 12 * 1238 / 1157, sp: 1 / 65536 };
const QUAD = { 10: 10, 11: 10.95, 12: 11.74988 }, XH = { 10: 4.30554, 11: 4.71457, 12: 5.16667 };
function len(s, pt) {
  const m = /^\s*([+-]?)\s*(\d+\.?\d*|\.\d+)\s*([a-z]{2})\s*$/i.exec(s ?? "");
  if (!m) return null;
  const u = m[3].toLowerCase(), f = u === "em" ? QUAD[pt] ?? pt : u === "ex" ? XH[pt] ?? pt * 0.43 : UNIT[u];
  return f == null ? null : (m[1] === "-" ? -1 : 1) * +m[2] * f;
}
// (key=value options; a braced value's braces dropped: hmargin={2cm,3cm})
function keyvals(s) {
  const out = [], parts = []; let d = 0, cur = "";
  for (const c of s) { if (c === "{") d++; else if (c === "}") d--; if (c === "," && d === 0) { parts.push(cur); cur = ""; } else cur += c; }
  parts.push(cur);
  for (const p of parts) { const i = p.indexOf("="); const k = (i < 0 ? p : p.slice(0, i)).trim(); if (k) out.push([k, i < 0 ? null : p.slice(i + 1).trim().replace(/^\{([^]*)\}$/, "$1")]); }
  return out;
}
// (a value of one or two: {a,b}, or a alone for both)
const two = (v) => { const p = String(v ?? "").split(",").map((x) => x.trim()); return [p[0], p.length > 1 ? p[1] : p[0]]; };
const ratio = (v) => { const m = /^\s*([\d.]+)\s*:\s*([\d.]+)\s*$/.exec(v ?? ""); return m && +m[1] + +m[2] > 0 ? +m[1] / (+m[1] + +m[2]) : null; };
const AMS = /^ams(art|proc|book)$/;

/** The page of a document of class cls with the class options clsOpt, and geometry's options (one string per
 * \usepackage{geometry} or \geometry, in order), or null without geometry. */
export function pageOf(cls, clsOpt, geom) {
  const ams = AMS.test(cls), co = String(clsOpt || "").split(",").map((x) => x.trim());
  let pt = 10, paper = "letter", land = false, side2 = ams || /^(book|amsbook)$/.test(cls);
  for (const o of co) {
    let m;
    if ((m = /^(\d+)pt$/.exec(o))) pt = +m[1];
    // (the AMS classes know a4paper and letterpaper only: another leaves their page Letter)
    else if ((m = /^(a4|a5|b5|letter|legal|executive)paper$/.exec(o)) && (!ams || /^(a4|letter)$/.test(m[1]))) paper = m[1];
    else if (o === "landscape") land = true;
    else if (o === "twoside") side2 = true; else if (o === "oneside") side2 = false;
  }
  const base = ams ? 360 : ({ 10: 345, 11: 360, 12: 390 }[pt] ?? 345);
  // (the class's head, foot and marginal notes, in pt: [headheight, headsep, footskip, marginparsep])
  const bk = /^book$/.test(cls), k = pt - 10;
  const hf = ams ? [8, 14, /^amsbook$/.test(cls) ? 18 : 12, 11] : bk ? [12, [18.06749, 19.8738, 19.8738][k] ?? 19.8738, [25.29494, 27.46295, 30][k] ?? 30, 7] : [12, 25, 30, pt === 10 ? 11 : 10];
  let [pw, ph] = PAPER[paper].map((x) => x * MM);
  if (land) [pw, ph] = [ph, pw];
  // ---- the class's own layout: article, report and book (and a class not known here, as article): the width the
  //  size's, no wider than the paper less 2in; the height whole lines less 3.5in, and the first line's; the odd page's
  //  margin half the rest (one-sided) or 2/5 of it (two-sided), less 1in; head and foot shared above and below; each
  //  to whole points, as TeX's values are. AMS: 360pt wide, centred.
  const cw = (w) => ams ? 360 : Math.min(base, Math.trunc(w - 2 * IN));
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
  const g = geom ? keyvals(geom.join(",")) : null;
  if (g) {
    // ---- geometry: its options in order, a later one over an earlier, a Boolean as true, =true or =false; the class's
    //  options without a value first (a global option is geometry's too: a paper, twoside, landscape), and reset back
    //  to them
    const L = (v) => (v == null ? null : len(v, pt)), on = (v) => v == null || v === "true";
    const step = (s, key, v) => {
      let m;
      switch (key) {
        case "landscape": s.land = on(v); break;
        case "portrait": s.land = !on(v); break;
        case "twoside": s.two = on(v); break;
        case "oneside": s.two = !on(v); break;
        case "pass": s.pass = on(v); break;
        case "includehead": s.head = on(v); break;
        case "includefoot": s.foot = on(v); break;
        case "includeheadfoot": s.head = s.foot = on(v); break;
        case "includemp": s.mp = on(v); break;
        case "includeall": s.head = s.foot = s.mp = on(v); break;
        case "ignorehead": if (on(v)) s.head = false; break;
        case "ignorefoot": if (on(v)) s.foot = false; break;
        case "ignoreheadfoot": if (on(v)) s.head = s.foot = false; break;
        case "ignoremp": if (on(v)) s.mp = false; break;
        case "ignoreall": if (on(v)) s.head = s.foot = s.mp = false; break;
        case "paper": case "papername": if ((m = /^(\w+)paper$/.exec(v ?? "")) && PAPER[m[1]]) { s.size = PAPER[m[1]].map((x) => x * MM); s.named = true; } break;
        case "paperwidth": s.size = [L(v) ?? s.size[0], s.size[1]]; s.named = false; break;
        case "paperheight": s.size = [s.size[0], L(v) ?? s.size[1]]; s.named = false; break;
        case "papersize": { const [w, h] = two(v).map(L); if (w && h) { s.size = [w, h]; s.named = false; } break; }
        case "margin": [s.L, s.T] = two(v).map(L); s.R = s.L; s.B = s.T; break;
        case "hmargin": [s.L, s.R] = two(v).map(L); break;
        case "vmargin": [s.T, s.B] = two(v).map(L); break;
        case "left": case "lmargin": case "inner": s.L = L(v); break;
        case "right": case "rmargin": case "outer": s.R = L(v); break;
        case "top": case "tmargin": s.T = L(v); break;
        case "bottom": case "bmargin": s.B = L(v); break;
        case "textwidth": s.W = L(v); break;
        case "textheight": s.H = L(v); break;
        case "width": case "totalwidth": s.TW = L(v); break;
        case "height": case "totalheight": s.TH = L(v); break;
        case "body": [s.W, s.H] = two(v).map(L); break;
        case "total": [s.TW, s.TH] = two(v).map(L); break;
        case "hscale": s.hs = +v || null; break;
        case "vscale": s.vs = +v || null; break;
        case "scale": [s.hs, s.vs] = two(v).map((x) => +x || null); break;
        case "hmarginratio": s.hr = ratio(v); break;
        case "vmarginratio": s.vr = ratio(v); break;
        case "marginratio": [s.hr, s.vr] = two(v).map(ratio); break;
        case "headheight": case "head": s.hh = L(v) ?? s.hh; break;
        case "headsep": s.hsep = L(v) ?? s.hsep; break;
        case "footskip": case "foot": s.fskip = L(v) ?? s.fskip; break;
        case "marginparwidth": case "marginpar": s.mpw = L(v); break;
        case "marginparsep": s.mpsep = L(v) ?? s.mpsep; break;
        default: if ((m = /^(\w+)paper$/.exec(key)) && PAPER[m[1]]) { s.size = PAPER[m[1]].map((x) => x * MM); s.named = true; }
      }
    };
    const base = { L: null, R: null, T: null, B: null, W: null, H: null, TW: null, TH: null, hs: null, vs: null, hr: null, vr: null, head: false, foot: false, mp: false, pass: false, hh: hf[0], hsep: hf[1], fskip: hf[2], mpsep: hf[3], mpw: null, size: PAPER.letter.map((x) => x * MM), named: true, land, two: side2 };
    for (const o of co) if (o && !o.includes("=") && o !== "landscape" && o !== "portrait") step(base, o, null);
    let s = { ...base };
    for (const [key, v] of g) { if (key === "reset") { if (on(v)) s = { ...base }; } else step(s, key, v); }
    side2 = s.two;
    if (!s.pass) {
      [pw, ph] = s.size;
      // (one turn at most: a named paper is landscape when geometry's orientation, the class's by default, is; a paper
      //  given by its dimensions turns only when geometry's own orientation differs from the class's)
      if (s.named ? s.land : s.land !== land) [pw, ph] = [ph, pw];
      // (one side's two margins and its total body (text, and the head and foot or the marginal notes included): both
      //  margins over a body given; a body given, or a scale, and the margins from it at the ratio; one margin alone and
      //  a ratio given, the other from it; one margin alone, the other the default scale's (0.7) margin times the
      //  ratio's first part; nothing, the scale's body (0.7)), as geometry's output has it
      const side = (P, a, b, w, sc, r, rGiven) => {
        if (a != null && b != null) return [P - a - b, a];
        if (w == null && sc != null) w = sc * P;
        if (w != null) return [w, a ?? (b != null ? P - w - b : (P - w) * r)];
        if (a != null || b != null) {
          if (rGiven != null) { if (a == null) a = b * rGiven / (1 - rGiven); else b = a * (1 - rGiven) / rGiven; }
          else if (a == null) a = 0.3 * P * r; else b = 0.3 * P * r;
          return [P - a - b, a];
        }
        return [0.7 * P, 0.3 * P * r];
      };
      const mp = s.mp ? (s.mpw ?? mpw(cpw, cw(cpw), cs2)) + s.mpsep : 0, hd = s.head ? s.hh + s.hsep : 0, ft = s.foot ? s.fskip : 0;
      const [tot, l] = side(pw, s.L, s.R, s.W != null ? s.W + mp : s.TW, s.hs, s.hr ?? (side2 ? 0.4 : 0.5), s.hr);
      const [totH, t] = side(ph, s.T, s.B, s.H != null ? s.H + hd + ft : s.TH, s.vs, s.vr ?? 0.4, s.vr);
      tw = tot - mp; left = l; th = totH - hd - ft; top = t + hd;
    }
  }
  const mm = (x) => Math.round((x / MM) * 100) / 100;
  return { paper: [mm(pw), mm(ph)], margins: [mm(left), mm(pw - left - tw), mm(top), mm(ph - top - th)], textwidth: Math.round(tw * 1000) / 1000, ptsize: pt, base };
}
