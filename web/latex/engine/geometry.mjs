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
// (and a register's, a factor of it or its own: 0.8\paperwidth, -\headsep; the factor to TeX's 1/65536; reg: the
//  registers' values in pt; one not among them is none)
function len(s, pt, reg) {
  // (\dimexpr's sums, each term a length or a factor of a register)
  const e = /^\s*\\dimexpr(?![a-z])([^()*/]*)$/i.exec(s ?? "");
  if (e) { let t = 0; for (const x of e[1].trim().replace(/\\relax$/, "").match(/[+-][\s+-]*[^+-]*|[^+-]+/g) ?? [""]) { const v = len(x, pt, reg); if (v == null) return null; t += v; } return t; }
  // (each run of spaces or digits read one way only, so a long one costs its length; past TeX's largest length, none)
  // (any signs before it, and TeX's decimal comma)
  const m = /^((?:[+-]\s*)*)(?:(\d+(?:[.,]\d*)?|[.,]\d+)\s*)?(?:\\([a-z]+)|([a-z]{2}))$/i.exec((s ?? "").trim());
  if (!m || (!m[3] && !m[2])) return null;
  const n = m[2] ? +m[2].replace(",", ".") : 1, sg = m[1].split("-").length % 2 ? 1 : -1, fit = (x) => (Math.abs(x) < 16384 ? sg * x : null);
  if (m[3]) return Object.hasOwn(reg, m[3]) ? fit(Math.round(n * 65536) / 65536 * reg[m[3]]) : null;
  const u = m[4].toLowerCase(), f = u === "em" ? QUAD[pt] ?? pt : u === "ex" ? XH[pt] ?? pt * 0.43 : UNIT[u];
  return f == null ? null : fit(n * f);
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

const LATE = /paper|^(head(height|sep)?|foot(skip)?|marginpar(width|sep)?|columnsep|bindingoffset|no(head|foot|headfoot|marginpar))$/;
/** Called once by render.mjs installGeometry: the page geometry's options give, from the class's (c: geom, the options'
 * strings in order; co, the class's options; known, whether its layout is; pt; hf, [headheight, headsep, footskip, marginparsep]; land and side2, the
 * class's; pw, ph, tw, left, th, top, the class's page; mp(), its marginal note width; par, the AMS classes' \parindent), in pt:
 * { pw, ph, tw, left, th, top }, or null for pass */
export function install() {
  return (c) => {
    // ---- geometry: its options in order, a later one over an earlier, a Boolean as true, =true or =false; the class's
    //  options without a value first (a global option is geometry's too: a paper, twoside, landscape), and reset back
    //  to them
    let reg = {};
    const L = (v) => (v == null ? null : len(v, c.pt, reg)), on = (v) => v == null || v === "true";
    // (a paper by its name; one of its sides set, an unread one said (bad))
    const named = (s, n) => { s.size = PAPER[n].map((x) => x * MM); s.named = true; s.bad = [false, false]; };
    const read = (s, i, v) => { const x = L(v), ok = x > 0; s.bad = s.bad.map((b, k) => (k === i ? !ok : b)); if (ok) s.size = i ? [s.size[0], x] : [x, s.size[1]]; };
    const step = (s, key, v) => {
      let m;
      switch (key) {
        case "landscape": s.land = on(v); break;
        case "portrait": s.land = !on(v); break;
        case "twoside": s.two = on(v); break;
        case "oneside": s.two = !on(v); break;
        case "twocolumn": s.cols = on(v); break;
        case "onecolumn": s.cols = !on(v); break;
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
        case "paper": case "papername": if ((m = /^(\w+)paper$/.exec(v ?? "")) && Object.hasOwn(PAPER, m[1])) named(s, m[1]); break;
        case "paperwidth": if (v != null) read(s, 0, v); break;
        case "paperheight": if (v != null) read(s, 1, v); break;
        case "papersize": if (v != null) { const [w, h] = two(v); read(s, 0, w); reg = late(s, reg); read(s, 1, h); } break;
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
        case "bindingoffset": s.bo = L(v) ?? s.bo; break;
        case "columnsep": s.csep = L(v) ?? s.csep; break;
        case "nohead": if (on(v)) s.hh = s.hsep = 0; break;
        case "nofoot": if (on(v)) s.fskip = 0; break;
        case "noheadfoot": if (on(v)) s.hh = s.hsep = s.fskip = 0; break;
        case "nomarginpar": if (on(v)) s.mpw = s.mpsep = 0; break;
        default: if ((m = /^(\w+)paper$/.exec(key)) && Object.hasOwn(PAPER, m[1])) named(s, m[1]);
      }
    };
    const base = { L: null, R: null, T: null, B: null, W: null, H: null, TW: null, TH: null, hs: null, vs: null, hr: null, vr: null, head: false, foot: false, mp: false, pass: false, hh: c.hf[0], hsep: c.hf[1], fskip: c.hf[2], mpsep: c.hf[3], mpw: null, csep: 10, bo: 0, size: [c.pw, c.ph], named: false, bad: [false, false], land: c.land, two: c.side2, cols: false };
    for (const o of c.co) if (o && !o.includes("=") && o !== "landscape" && o !== "portrait") step(base, o, null);
    const layout = (s) => {
      const side2 = s.two;
      let [pw, ph] = s.size;
      // (one turn at most: a named paper, whatever dimensions it was then given, when geometry's orientation, the class's
      //  by default, is landscape; the class's own paper only when geometry's orientation differs from the class's)
      if (s.named ? s.land : s.land !== c.land) [pw, ph] = [ph, pw];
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
      // (bindingoffset: the page laid out on the paper less it, and moved right by it)
      // (the marginal notes on one side of the text; in two columns, on both)
      const mp1 = s.mp ? (s.mpw ?? c.mp()) + s.mpsep : 0, mp = s.cols ? 2 * mp1 : mp1, hd = s.head ? s.hh + s.hsep : 0, ft = s.foot ? s.fskip : 0;
      const [tot, l] = side(pw - s.bo, s.L, s.R, s.W != null ? s.W + mp : s.TW, s.hs, s.hr ?? (side2 ? 0.4 : 0.5), s.hr);
      const [totH, t] = side(ph, s.T, s.B, s.H != null ? s.H + hd + ft : s.TH, s.vs, s.vr ?? 0.4, s.vr);
      return { pw, ph, tw: tot - mp, left: s.bo + (s.cols ? l + mp1 : l), th: totH - hd - ft, top: t + hd, unread: s.bad.includes(true) };
    };
    // (the registers an option can be a factor of: the class's, then what each \usepackage or \geometry sets for the
    //  next; reset, the class's again. The columns' width (\columnwidth, \linewidth, \hsize) stays the class's, 0 in the
    //  AMS classes' preamble. A class whose layout isn't known here: the paper's alone, and the text's once geometry
    //  has set it)
    const ams = c.hf[0] === 8, k = c.pt - 10, cols = c.co.includes("twocolumn"), whole = (x) => (ams ? x : Math.trunc(x));
    const regs = (p, s) => {
      const cw = ams ? 0 : cols ? (c.tw - 10) / 2 : c.tw, own = { paperwidth: p.pw, paperheight: p.ph };
      if (!c.known) return p === c ? own : { ...own, textwidth: p.tw, textheight: p.th };
      const osm = p.left - IN, esm = p.pw - p.left - p.tw - IN;
      return late(s, { textwidth: p.tw, textheight: p.th, oddsidemargin: osm, evensidemargin: p === c ? whole(esm) : s.two ? esm : osm - s.bo, topmargin: p.top - IN - s.hh - s.hsep, columnwidth: cw, linewidth: cw, hsize: cw,
        // (the AMS classes', known by their head, 12pt at 10pt and a point more a size)
        baselineskip: ams ? 12 + k : [12, 13.6, 14.5][k] ?? 12, topskip: ams ? 10 : c.pt, parindent: ams ? c.par : cols ? QUAD[c.pt] ?? 10 : [15, 17, 1.5 * QUAD[12]][k] ?? 15 }, own);
    };
    // (geometry reads its options twice: the margins and the body as they come, with the registers as they were before
    //  these options; then those that set a register (LATE), in order, each with what the ones before it set, the paper
    //  not yet turned)
    const late = (s, reg, own = { paperwidth: s.size[0], paperheight: s.size[1] }) => (c.known ? { ...reg, ...own, headheight: s.hh, headsep: s.hsep, footskip: s.fskip, marginparwidth: s.mpw ?? c.mp(), marginparsep: s.mpsep, columnsep: s.csep } : { ...reg, ...own });
    const reg0 = regs(c, base);
    // (what pass puts back to the class's: the registers)
    const own = Object.fromEntries(["hh", "hsep", "fskip", "mpsep", "mpw", "csep", "bo", "size", "named", "bad", "two", "cols"].map((k) => [k, base[k]]));
    let s = { ...base }, page = null, again = [], work = 0, held = false;
    reg = reg0;
    for (const o of c.geom) {
      const old = s; let n = again.length; s = { ...s };
      for (const [key, v] of keyvals(o)) {
        if (key === "reset") { if (on(v)) { s = { ...base }; reg = reg0; again = []; n = 0; } }
        else if (LATE.test(key)) again.push([key, v]); else step(s, key, v);
      }
      if (s.pass) {
        // (with pass the page is the class's, and what sets a register waits for the next call without it; a margin is
        //  kept only where one was given before)
        for (const k of ["L", "R", "T", "B"]) if (old[k] == null) s[k] = null;
        Object.assign(s, own); held = true; page = null; reg = reg0; continue;
      }
      // (the options so far that set a register are read again, from the class's paper: headsep=2\headsep doubles it at each
      //  \geometry, headsep=.1\paperwidth stays; needed only when one is a factor or waits, and to a bound)
      const all = (work += n) < 2e5 && (held || again.slice(0, n).some(([, v]) => v?.includes("\\")));
      if (all && n) { s.size = base.size; s.named = base.named; s.bad = base.bad; }
      for (const [key, v] of all ? again : again.slice(n)) { reg = late(s, reg); step(s, key, v); }
      held = false; page = layout(s);
      // (a scale is the body's size from there on, whatever the paper or scale given later)
      if (s.hs != null) { if (s.W == null) s.TW ??= s.hs * (page.pw - s.bo); s.hs = null; }
      if (s.vs != null) { if (s.H == null) s.TH ??= s.vs * page.ph; s.vs = null; }
      reg = regs(page, s);
    }
    return page;
  };
}
