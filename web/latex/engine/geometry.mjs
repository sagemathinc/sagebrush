// geometry's options (\usepackage[...]{geometry}, \geometry{...} in the preamble) read into the document's page, a lazy
// chunk (dist/sagebrush-latex-geometry.js): engine/page.mjs, in the main group, has the class's own page, and asks for
// this when a document loads geometry (render.mjs: needGeometry; pipeline.mjs declaresGeometry preloads it). Every rule
// here was fitted to TeX Live's output (geometry is LPPL: its documentation and output only). The CLI and the tests
// install it at once.
const IN = 72.27, MM = IN / 25.4;
// (papers in mm: the classes' and geometry's a0-a6, b0-b6, letter, legal, executive)
const PAPER = { letter: [215.9, 279.4], legal: [215.9, 355.6], executive: [184.15, 266.7], a0: [841, 1189], a1: [594, 841], a2: [420, 594], a3: [297, 420], a4: [210, 297], a5: [148, 210], a6: [105, 148], b0: [1000, 1414], b1: [707, 1000], b2: [500, 707], b3: [353, 500], b4: [250, 353], b5: [176, 250], b6: [125, 176] };
// (a length in pt: TeX's units, any case, a sign allowed; em and ex the class font's (cmr's quad and x-height at 10, 11,
//  12pt))
const UNIT = { pt: 1, mm: MM, cm: 10 * MM, in: IN, bp: IN / 72, pc: 12, dd: 1238 / 1157, cc: 12 * 1238 / 1157, sp: 1 / 65536 };
const QUAD = { 10: 10, 11: 10.95, 12: 11.74988 }, XH = { 10: 4.30554, 11: 4.71457, 12: 5.16667 };
function len(s, pt, size = [0, 0]) {
  // (\dimexpr's sums, each term a length or a number times one; and a part of the paper, size)
  const e = /^\s*\\dimexpr\b([^()\\*/]*(?:\\paper(?:width|height)[^()\\*/]*)*)(?:\\relax)?\s*$/.exec(s ?? "");
  if (e) { let t = 0; for (const x of e[1].match(/[+-]?[^+-]+/g) ?? [""]) { const v = len(x, pt, size); if (v == null) return null; t += v; } return t; }
  const q = /^\s*([+-]?)\s*(\d*\.?\d*)\s*\\paper(width|height)\s*$/.exec(s ?? "");
  if (q && q[2] !== ".") return (q[1] === "-" ? -1 : 1) * (q[2] ? +q[2] : 1) * size[q[3] === "width" ? 0 : 1];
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

/** Called once by render.mjs installGeometry: the page geometry's options give, from the class's (c: geom, the options'
 * strings in order; co, the class's options; pt; hf, [headheight, headsep, footskip, marginparsep]; land and side2, the
 * class's; mp(), the class's marginal note width), in pt: { pw, ph, tw, left, th, top }, or null for pass */
export function install() {
  return (c) => {
    // ---- geometry: its options in order, a later one over an earlier, a Boolean as true, =true or =false; the class's
    //  options without a value first (a global option is geometry's too: a paper, twoside, landscape), and reset back
    //  to them
    // (\paperwidth and \paperheight: in a length of the paper's own, the paper as the options before it have it, a named
    //  one upright; in any other, the paper as it was before this \usepackage or \geometry: now)
    let now = c.size;
    const L = (v, size = now) => (v == null ? null : len(v, c.pt, size)), on = (v) => v == null || v === "true";
    // (a paper by its name stands upright; one of its sides set, an unread one said (bad))
    const named = (s, n) => { s.size = PAPER[n].map((x) => x * MM); s.lies = false; s.bad = [false, false]; };
    const read = (s, i, v) => { const x = L(v, s.size), ok = x > 0; s.bad = s.bad.map((b, k) => (k === i ? !ok : b)); if (ok) s.size = i ? [s.size[0], x] : [x, s.size[1]]; };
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
        case "paper": case "papername": if ((m = /^(\w+)paper$/.exec(v ?? "")) && PAPER[m[1]]) named(s, m[1]); break;
        case "paperwidth": read(s, 0, v); break;
        case "paperheight": read(s, 1, v); break;
        case "papersize": two(v).forEach((x, i) => read(s, i, x)); break;
        case "margin": [s.L, s.T] = two(v).map((x) => L(x)); s.R = s.L; s.B = s.T; break;
        case "hmargin": [s.L, s.R] = two(v).map((x) => L(x)); break;
        case "vmargin": [s.T, s.B] = two(v).map((x) => L(x)); break;
        case "left": case "lmargin": case "inner": s.L = L(v); break;
        case "right": case "rmargin": case "outer": s.R = L(v); break;
        case "top": case "tmargin": s.T = L(v); break;
        case "bottom": case "bmargin": s.B = L(v); break;
        case "textwidth": s.W = L(v); break;
        case "textheight": s.H = L(v); break;
        case "width": case "totalwidth": s.TW = L(v); break;
        case "height": case "totalheight": s.TH = L(v); break;
        case "body": [s.W, s.H] = two(v).map((x) => L(x)); break;
        case "total": [s.TW, s.TH] = two(v).map((x) => L(x)); break;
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
        default: if ((m = /^(\w+)paper$/.exec(key)) && PAPER[m[1]]) named(s, m[1]);
      }
    };
    const base = { L: null, R: null, T: null, B: null, W: null, H: null, TW: null, TH: null, hs: null, vs: null, hr: null, vr: null, head: false, foot: false, mp: false, pass: false, hh: c.hf[0], hsep: c.hf[1], fskip: c.hf[2], mpsep: c.hf[3], mpw: null, size: c.size, lies: c.land, bad: [false, false], land: c.land, two: c.side2 };
    for (const o of c.co) if (o && !o.includes("=") && o !== "landscape" && o !== "portrait") step(base, o, null);
    let s = { ...base };
    // (one turn at most, to geometry's orientation, the class's by default: of a named paper from upright; of the class's
    //  own, with its sides set or not, from how the class laid it)
    const laid = () => (s.land !== s.lies ? [s.size[1], s.size[0]] : s.size);
    for (const o of c.geom) { now = laid(); for (const [key, v] of keyvals(o)) { if (key === "reset") { if (on(v)) s = { ...base }; } else step(s, key, v); } }
    const side2 = s.two;
    if (s.pass) return null;
    {
      const [pw, ph] = laid();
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
      const mp = s.mp ? (s.mpw ?? c.mp()) + s.mpsep : 0, hd = s.head ? s.hh + s.hsep : 0, ft = s.foot ? s.fskip : 0;
      const [tot, l] = side(pw, s.L, s.R, s.W != null ? s.W + mp : s.TW, s.hs, s.hr ?? (side2 ? 0.4 : 0.5), s.hr);
      const [totH, t] = side(ph, s.T, s.B, s.H != null ? s.H + hd + ft : s.TH, s.vs, s.vr ?? 0.4, s.vr);
      return { pw, ph, tw: tot - mp, left: l, th: totH - hd - ft, top: t + hd, unread: s.bad[0] || s.bad[1] };
    }
  };
}
