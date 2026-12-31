// Pictures, for the figures' chunk (engine/figures.mjs): the size of a TikZ node's text, and LaTeX's own picture environment
// drawn as SVG. What they use of the renderer is given at install (render.mjs installFigures): a chunk is a bundle of its
// own, and importing the renderer would carry a second copy of it.
import { TIKZ_LIMITS, TikzError, designWidth, utf8Len } from "./tikz-shared.mjs";

let D = null;
/** What the renderer gives: texMath, KATEX_ERROR, tree() (KaTeX's layout, or null), dimPt, isCs, codeOf, and mathSrc and mathMacros (a formula as texMath draws it). */
export function setPictureHost(d) { D = d; }

// ------------------------------------------------------------------ TikZ node text (for tikz.mjs: opts.label)
// A node's text, one line of it, as KaTeX's HTML and its size in pt at 10pt (TeX's text box: width, height, depth):
// text as \text{...} in the node's family (KaTeX's fonts are Computer Modern-based, as TeX's are), $...$ as math. The size is
// read from KaTeX's layout tree: each symbol's advance width (a run of text KaTeX merged into one symbol, character by
// character), the spaces it puts between atoms, a script's or a fraction's widest row, scaled by its size class.
const FAMILY = { bold: "textbf", italic: "textit", sans: "textsf", mono: "texttt" };
const SIZE_CLASS = [0, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.44, 1.728, 2.074, 2.488];
const CHAR_W = new Map();
/** (how many characters charWidth has typeset alone: each distinct one once, while kept; for the tests) */
export const charWidthRenders = { n: 0 };
// (a node's text KaTeX can't typeset: marked as KaTeX's, so a picture's render without the math fix-ups asks for them,
//  needMath, as a formula in the text does (#18158: a label's \abs{x} drawn only after a formula in the text had fetched them))
function labelError(text) { const e = new TikzError("a node's text KaTeX can't typeset: " + text.slice(0, 60)); e.katex = true; return e; }
export function tikzLabel(text, font = {}, macros = {}, macroSig = "", stats = { katexErrors: 0, katexErrorSamples: [], katexWarnings: 0 }, refs = (s) => s) {
  const fam = FAMILY[font.family] || "text";
  let src = "", i = 0, buf = "";
  const flushText = () => { if (buf.trim()) src += "\\" + fam + "{" + buf + "}"; else if (buf) src += "\\ "; buf = ""; };
  while (i < text.length) {
    const c = text[i];
    if (c === "\\" && i + 1 < text.length) { buf += c + text[i + 1]; i += 2; continue; }
    if (c === "$") {
      const j = text.indexOf("$", i + 1);
      if (j < 0) throw new TikzError("a node's text with a $ not closed");
      flushText(); src += "{" + text.slice(i + 1, j) + "}"; i = j + 1; continue;
    }
    buf += c; i++;
  }
  flushText();
  const n0 = src;
  src = refs(src);
  // (tikz.mjs: its limits on a line's and a picture's text hold with the references' in it, in UTF-8 bytes)
  const more = src === n0 ? 0 : Math.max(0, utf8Len(src) - utf8Len(n0));
  if (!src) return { html: "", w: 0, h: 0, d: 0, more };
  const { html, undef } = D.texMath(src, false, macros, macroSig, stats);
  if (undef.length || html.includes(D.KATEX_ERROR)) throw labelError(refs(text));
  if (!D.tree()) {
    // (no layout tree: an estimate that errs large, half an em a character, a full line's height and depth)
    return { html, w: 5.5 * [...refs(text).replace(/[$\\{}]/g, "")].length, h: 7.5, d: 2.5, more };
  }
  let tree;
  // (laid out as texMath drew it: the same source and macros, render.mjs's mathSrc and mathMacros)
  try { tree = D.tree()(D.mathSrc(src, macros), { displayMode: false, throwOnError: true, trust: false, maxSize: 20, maxExpand: 1000, strict: "ignore", macros: D.mathMacros(macros) }); }
  catch { throw labelError(refs(text)); }
  return { html, w: 10 * treeWidth(tree), h: 10 * Math.max(0, tree.height), d: 10 * Math.max(0, tree.depth), more };
}
/** A renderer's method: the marks render.mjs tikzStr left for a \cite, \ref, \label or \nocite, as KaTeX's text (or nothing). */
export function tikzRefs(s) {
  let size = 0;
  return s.replace(/\\[A-Za-z]+ *\{\ue001(\d+):((?:[^{}]|\{[^{}]*\})*)\}/g, (was, i, own) => {
    let n = this.tikzNodes?.[i - 1];
    if (!n) return was;
    if (own) {
      const [key, opt, pre] = own.split("\ue003").map((x) => x.replace(/(\\[A-Za-z@]+)\ue002/g, "$1 ").replace(/\ue002/g, "").replace(/[\ue100-\ue17f]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xe100)));
      n = { ...n, key, ...(n.opt != null ? { opt } : {}), ...(n.pre != null ? { pre } : {}) };
    }
    this.tikzRef(n);
    if (n.t === "L") return "";
    n.names = this.nm;
    // (natbib's aliases: only those cited here are typeset, in the citation's order, as each may cite others; al: every
    //  alias's name, for a loop's variable as the key)
    if (n.as !== undefined) {
      const g = n.al ? n.key.split(",").map((k) => k.trim()).filter(Boolean).map((k) => n.kids?.[n.al.indexOf(k)]) : n.kids;
      n.html = g.map((x) => (x ? this.captured(() => this.inline(x.kids, { st: {} }), "") : ["(alias?)", []])); n.as = g.length;
    }
    const t = "\\text{" + this.refTex(n) + "}";
    // (a note can be long, and a \foreach repeats it: the line's limit holds for what is typeset)
    if ((size += utf8Len(t)) > TIKZ_LIMITS.LABEL_TEXT) throw new TikzError("a line of a node's text over " + TIKZ_LIMITS.LABEL_TEXT / 1024 + " KiB");
    return t;
  });
}
const em = (v) => (typeof v === "string" && /em$/.test(v) ? parseFloat(v) || 0 : 0);
function treeWidth(n, depth = 0) {
  if (!n || depth > 60) return 0;
  const cls = n.classes || [];
  if (cls.includes("katex-mathml")) return 0;
  const st = n.style || {};
  let w;
  if (typeof n.text === "string") {
    const chars = [...n.text];
    w = chars.length <= 1 ? n.width || 0 : chars.reduce((a, c) => a + charWidth(c, cls), 0);
    // (a math letter's box includes its italic correction in TeX, as KaTeX's advance doesn't: errs wide before a subscript)
    if (cls.includes("mathnormal") && n.italic > 0) w += n.italic;
  } else {
    const kids = (n.children || []).map((k) => treeWidth(k, depth + 1));
    w = cls.includes("vlist") ? Math.max(0, ...kids) : kids.reduce((a, b) => a + b, 0);
    const reset = cls.find((c) => /^reset-size\d+$/.test(c)), size = cls.find((c) => /^size\d+$/.test(c));
    if (reset && size) { const f = SIZE_CLASS[+size.slice(4)] / SIZE_CLASS[+reset.slice(10)]; w *= f * (f < 1 ? designWidth(f) : 1); }
  }
  if (cls.includes("nulldelimiter")) w += 0.12;
  w = Math.max(w, em(st.width), em(st.minWidth));
  return w + em(st.marginLeft) + em(st.marginRight) + em(st.paddingLeft) + em(st.paddingRight);
}
// (one character's width in a run KaTeX merged: rendered alone in the run's font, kept)
function charWidth(c, cls) {
  if (c === " " || c === "\u00a0") return 0.3333;
  const fam = ["textbf", "textit", "textsf", "texttt", "mathbf", "mathit"].find((f) => cls.includes(f)) || (cls.includes("mathnormal") ? "mathnormal" : "text");
  const key = fam + c;
  let w = CHAR_W.get(key);
  if (w === undefined) {
    const esc1 = /[#$%&_{}]/.test(c) ? "\\" + c : c === "\\" ? "\\textbackslash " : c === "^" ? "\\textasciicircum " : c === "~" ? "\\textasciitilde " : c;
    charWidthRenders.n++;
    try {
      const t = D.tree()(fam === "mathnormal" ? esc1 : "\\" + (fam.startsWith("math") ? fam : fam === "text" ? "text" : fam) + "{" + esc1 + "}", { throwOnError: true, strict: "ignore" });
      w = treeWidth(t);
    } catch { w = 0; }
    if (!(w > 0)) w = 0.6;   // (a character KaTeX has no metrics for: an estimate that errs large)
    // (every character kept, so each distinct one is typeset once: a picture's are at most its NODE_TEXT; cleared when
    //  large, between documents' worth)
    if (CHAR_W.size >= 200000) CHAR_W.clear();
    CHAR_W.set(key, w);
  }
  return w;
}

// ------------------------------------------------------------------ picture -> SVG
class PicParser {
  constructor(R, kids, ctx) { this.R = R; this.k = kids; this.p = 0; this.ctx = ctx; this.lw = 0.4; this.items = []; this.u = R.unitlength; }
  sp() { while (this.p < this.k.length && (this.R.isSp(this.k[this.p]) || this.R.csName(this.k[this.p]) === "par")) this.p++; }
  ch(code) { this.sp(); if (this.R.isChar(this.k[this.p], code)) { this.p++; return true; } return false; }
  coord() {   // (x,y) -> [x, y] or null
    const save = this.p;
    if (!this.ch(40)) return null;
    let s = "";
    while (this.p < this.k.length && !this.R.isChar(this.k[this.p], 41)) { const n = this.k[this.p++]; s += n.t === "x" && !D.isCs(n.v) ? String.fromCodePoint(D.codeOf(n.v)) : ""; }
    this.p++;
    const parts = s.split(",").map((x) => parseFloat(x));
    if (parts.length !== 2 || !parts.every(Number.isFinite)) { this.p = save; return null; }
    return parts;
  }
  group() { this.sp(); const n = this.k[this.p]; if (n && n.t === "g") { this.p++; return n.kids; } if (n) { this.p++; return [n]; } return []; }
  optStr() { this.sp(); if (!this.R.isChar(this.k[this.p], 91)) return null; let s = ""; this.p++; while (this.p < this.k.length && !this.R.isChar(this.k[this.p], 93)) { const n = this.k[this.p++]; if (n.t === "x" && !D.isCs(n.v)) s += String.fromCodePoint(D.codeOf(n.v)); } this.p++; return s; }
  num(kids) { const v = parseFloat(this.R.str(kids)); return Number.isFinite(v) ? v : 0; }
  // one picture object at (x, y): returns nothing, appends SVG items (coordinates in picture units)
  object(x, y, kids, depth = 0) {
    if (depth > 4) return;
    const sub = new PicParser(this.R, kids, this.ctx); sub.u = this.u; sub.lw = this.lw;
    sub.sp();
    const nm = this.R.csName(sub.k[sub.p]);
    if (nm === "line" || nm === "vector") {
      sub.p++; const d = sub.coord(); const len = sub.num(sub.group());
      if (d) { const [dx, dy] = d; let ex, ey; if (dx === 0) { ex = 0; ey = Math.sign(dy) * len; } else { ex = Math.sign(dx) * len; ey = (dy / dx) * ex; } this.items.push({ t: nm, x1: x, y1: y, x2: x + ex, y2: y + ey, lw: this.lw }); }
    } else if (nm === "circle") {
      sub.p++; const fill = sub.ch(42); const d = sub.num(sub.group()); this.items.push({ t: "circle", x, y, r: d / 2, fill, lw: this.lw });
    } else if (nm === "oval") {
      sub.p++; const d = sub.coord(); const part = sub.optStr() || ""; if (d) this.items.push({ t: "oval", x, y, w: d[0], h: d[1], part, lw: this.lw });
    } else if (nm === "qbezier") {
      sub.p++; const a = sub.coord(), b = sub.coord(), c = sub.coord(); if (a && b && c) this.items.push({ t: "qb", a, b, c, lw: this.lw });
    } else if (nm === "makebox" || nm === "framebox" || nm === "dashbox") {
      sub.p++; const d = sub.coord(); sub.optStr(); const txt = this.R.inline(sub.group(), this.ctx); this.items.push({ t: "text", x: x + (d ? d[0] / 2 : 0), y: y + (d ? d[1] / 2 : 0), html: txt, anchor: "c", box: nm === "framebox" && d ? d : null });
    } else {
      const html = this.R.inline(kids, this.ctx);
      if (html.trim()) this.items.push({ t: "text", x, y, html, anchor: "bl" });
    }
  }
  render() {
    const size = this.coord() || [10, 10]; const off = this.coord() || [0, 0];
    let guard = 0;
    while (this.p < this.k.length && guard++ < 20000) {
      this.sp(); if (this.p >= this.k.length) break;
      const n = this.k[this.p]; const nm = this.R.csName(n);
      if (nm === "put") { this.p++; const c = this.coord(); const g = this.group(); if (c) this.object(c[0], c[1], g); continue; }
      if (nm === "multiput") { this.p++; const c = this.coord(); const d = this.coord(); const cnt = Math.min(500, Math.max(0, Math.floor(this.num(this.group())))); const g = this.group(); if (c && d) for (let q = 0; q < cnt; q++) this.object(c[0] + q * d[0], c[1] + q * d[1], g); continue; }
      if (nm === "qbezier") { this.object(0, 0, [n].concat(this.k.slice(this.p + 1, this.p + 1 + this.countCoords(this.p + 1, 3)))); this.p += 1 + this.countCoords(this.p + 1, 3); continue; }
      if (nm === "thicklines") { this.lw = 0.8; this.p++; continue; }
      if (nm === "thinlines") { this.lw = 0.4; this.p++; continue; }
      if (nm === "linethickness") { this.p++; const v = D.dimPt(this.R.str(this.group())); if (v !== null) this.lw = Math.max(0.05, Math.min(10, v)); continue; }
      if (nm === "setlength") { this.p++; const a = this.group(); const b = this.group(); if (this.R.str(a).trim() === "\\unitlength") { const v = D.dimPt(this.R.str(b)); if (v) this.u = v; } continue; }
      this.p++;
    }
    // SVG in pt (1 picture unit = this.u pt), y up
    const u = this.u, W = Math.max(1, size[0] * u), H = Math.max(1, size[1] * u), x0 = off[0], y0 = off[1];
    const X = (x) => ((x - x0) * u).toFixed(2), Y = (y) => (H - (y - y0) * u).toFixed(2);
    let svg = "", html = "";
    for (const it of this.items.slice(0, 5000)) {
      const sw = (it.lw || 0.4).toFixed(2);
      if (it.t === "line" || it.t === "vector") {
        svg += '<line x1="' + X(it.x1) + '" y1="' + Y(it.y1) + '" x2="' + X(it.x2) + '" y2="' + Y(it.y2) + '" stroke="currentColor" stroke-width="' + sw + '"' + (it.t === "vector" ? ' marker-end="url(#ah)"' : "") + "/>";
      } else if (it.t === "circle") {
        svg += '<circle cx="' + X(it.x) + '" cy="' + Y(it.y) + '" r="' + (it.r * u).toFixed(2) + '" ' + (it.fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="' + sw + '"') + "/>";
      } else if (it.t === "oval") {
        const w = it.w * u, h = it.h * u, r = Math.min(w, h) / 2, cx = +X(it.x), cy = +Y(it.y);
        const x1 = cx - w / 2, y1 = cy - h / 2;
        const part = it.part.replace(/[^tblr]/g, "");
        if (!part) svg += '<rect x="' + x1.toFixed(2) + '" y="' + y1.toFixed(2) + '" width="' + w.toFixed(2) + '" height="' + h.toFixed(2) + '" rx="' + r.toFixed(2) + '" fill="none" stroke="currentColor" stroke-width="' + sw + '"/>';
        else {
          const clipT = part.includes("t") ? 0 : part.includes("b") ? h / 2 : 0, clipH = part.includes("t") && !part.includes("b") ? h / 2 : part.includes("b") && !part.includes("t") ? h / 2 : h;
          const clipL = part.includes("l") && !part.includes("r") ? 0 : part.includes("r") && !part.includes("l") ? w / 2 : 0, clipW = (part.includes("l") !== part.includes("r")) ? w / 2 : w;
          const cid = "oc" + (++this.R.idn);
          svg += '<clipPath id="' + cid + '"><rect x="' + (x1 + clipL - sw).toFixed(2) + '" y="' + (y1 + clipT - sw).toFixed(2) + '" width="' + (clipW + 2 * sw).toFixed(2) + '" height="' + (clipH + 2 * sw).toFixed(2) + '"/></clipPath>';
          svg += '<rect clip-path="url(#' + cid + ')" x="' + x1.toFixed(2) + '" y="' + y1.toFixed(2) + '" width="' + w.toFixed(2) + '" height="' + h.toFixed(2) + '" rx="' + r.toFixed(2) + '" fill="none" stroke="currentColor" stroke-width="' + sw + '"/>';
        }
      } else if (it.t === "qb") {
        svg += '<path d="M' + X(it.a[0]) + " " + Y(it.a[1]) + " Q" + X(it.b[0]) + " " + Y(it.b[1]) + " " + X(it.c[0]) + " " + Y(it.c[1]) + '" fill="none" stroke="currentColor" stroke-width="' + sw + '"/>';
      } else if (it.t === "text") {
        const left = ((it.x - x0) * u).toFixed(2), bottom = ((it.y - y0) * u).toFixed(2);
        if (it.box) svg += '<rect x="' + X(it.x - it.box[0] / 2) + '" y="' + Y(it.y + it.box[1] / 2) + '" width="' + (it.box[0] * u).toFixed(2) + '" height="' + (it.box[1] * u).toFixed(2) + '" fill="none" stroke="currentColor" stroke-width="0.4"/>';
        html += '<span class="pictext' + (it.anchor === "c" ? " pc" : "") + '" style="left:' + left + "pt;bottom:" + bottom + 'pt">' + it.html + "</span>";
      }
    }
    return '<span class="picture" style="width:' + W.toFixed(2) + "pt;height:" + H.toFixed(2) + 'pt"><svg width="' + W.toFixed(2) + 'pt" height="' + H.toFixed(2) + 'pt" viewBox="0 0 ' + W.toFixed(2) + " " + H.toFixed(2) + '" overflow="visible">' +
      '<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="currentColor"/></marker></defs>' + svg + "</svg>" + html + "</span>";
  }
  countCoords(from, n) { let q = from, seen = 0; while (q < this.k.length && seen < n) { if (this.R.isChar(this.k[q], 41)) seen++; q++; } return q - from; }
}

/** LaTeX's picture environment, its nodes kids, as HTML; R the renderer. */
export const pictureHtml = (R, kids, ctx) => new PicParser(R, kids, ctx).render();
