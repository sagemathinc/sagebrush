// TikZ in the preview: a tikzpicture's paths and nodes drawn as SVG and HTML. One entry point, renderTikz(src, opts, R):
// `src` the picture's source (its [options] first), as the renderer's str() gives it; R the renderer, of which only
// problem() and the document's colours (R.colors) and id counter (R.idn) are used, and opts.label, the renderer's typesetting
// of a node's text (KaTeX's HTML and its size). The subset: \draw, \fill,
// \filldraw, \path, \coordinate, \foreach, scope, \tikzset and .style; coordinates (x,y) with or without units, polar
// (a:r), named, + and ++, the calc library's ($(A)!t!(B)$) and ($(A)+(B)$); --, |-, -|, rectangle, circle, ellipse,
// arc, to[out,in] and bend, .. controls .., cycle, grid; colours (xcolor's names and mixes), line widths, dash
// patterns, opacity, rounded corners, arrows; scale, shift, rotate, applied as TikZ applies them; nodes (\node, node and
// coordinate on a path): shapes, separations, anchors, placement, labels, lines stopping at their borders. Anything else
// is a placeholder naming what stopped it, never a partial picture.
// Everything is bounded (TIKZ_LIMITS): the expansion of \foreach bodies and styles, path segments, grid lines, the
// math evaluator's depth and length, coordinates' size and the SVG's bytes.
// Geometry: the picture's user space is TeX points (1 cm = 72.27/2.54 pt), y up; a path is lines and cubic Béziers in
// user space, mapped by the current affine transform at the end (an affine map takes a Bézier to a Bézier exactly).

import { expandForeach, plotHandler, plotSamples, smoothCurve } from "./tikz-plot.mjs";
// (the limits, the named failure and two helpers live in tikz-shared.mjs, in the main group: render.mjs uses them
//  without this module, which is in the lazy figures' chunk; re-exported here for the tests and tools)
import { TIKZ_LIMITS, TikzError, isTikzError, utf8Len, designWidth } from "./tikz-shared.mjs";
export { TIKZ_LIMITS, TikzError, isTikzError, utf8Len, designWidth };

// (a style text's mark: appended to a key's own action, not replacing it; \x01 is in no picture's text, the lexer's input)
const BUILTIN = "\x01builtin,";
const PT_PER_CM = 72.27 / 2.54;
const UNITS = { pt: 1, cm: PT_PER_CM, mm: PT_PER_CM / 10, in: 72.27, bp: 72.27 / 72, pc: 12, sp: 1 / 65536, ex: 4.30554, em: 10.00002 };
const WIDTHS = { "ultra thin": 0.1, "very thin": 0.2, thin: 0.4, semithick: 0.6, thick: 0.8, "very thick": 1.2, "ultra thick": 1.6 };
// (xcolor's base colours, as its own definitions: names a document uses without \definecolor)
const BASE = {
  red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1], cyan: [0, 1, 1], magenta: [1, 0, 1], yellow: [1, 1, 0], black: [0, 0, 0],
  white: [1, 1, 1], gray: [0.5, 0.5, 0.5], darkgray: [0.25, 0.25, 0.25], lightgray: [0.75, 0.75, 0.75], brown: [0.75, 0.5, 0.25],
  lime: [0.75, 1, 0], olive: [0.5, 0.5, 0], orange: [1, 0.5, 0], pink: [1, 0.75, 0.75], purple: [0.75, 0, 0.25], teal: [0, 0.5, 0.5], violet: [0.5, 0, 0.5],
};

const fail = (why) => { throw new TikzError(why); };

// ------------------------------------------------------------------ the lexer: the source as tokens
// tokens: {t: "cs", v: name} (a control sequence), {t: "g", v: text} (a {group}, its text), {t: "o", v: text} (an
// [option list]), {t: "c", v: text} (a (coordinate), its text), {t: "ch", v: char}
function lex(src) {
  const out = [];
  let i = 0;
  const n = src.length;
  const balanced = (open, close) => {
    let d = 0, j = i;
    for (; j < n; j++) {
      const c = src[j];
      if (c === "\\" && j + 1 < n) { j++; continue; }
      if (c === open) d++;
      else if (c === close && --d === 0) break;
      else if (open !== "{" && c === "{") { const k = skipGroup(src, j); if (k < 0) fail("an unbalanced { in the picture"); j = k; }
    }
    if (j >= n) fail("an unbalanced " + open + " in the picture");
    const text = src.slice(i + 1, j);
    i = j + 1;
    return text;
  };
  while (i < n) {
    const c = src[i];
    if (c === "%") { while (i < n && src[i] !== "\n") i++; continue; }
    // (a blank line, an end of line then a line of only spaces or tabs, is TeX's \par: Codex on #18562, a blank line in
    //  an unbraced \foreach body stops TeX as a written \par does)
    if (c === "\n") {
      let j = i + 1;
      while (j < n && (src[j] === " " || src[j] === "\t" || src[j] === "\r")) j++;
      if (src[j] === "\n") { out.push({ t: "cs", v: "par" }); i = j; continue; }
    }
    if (/\s/.test(c)) { i++; continue; }
    if (c === "\\") {
      const m = /^\\([A-Za-z@]+|.)/.exec(src.slice(i, i + 64));
      if (!m) fail("a stray \\ in the picture");
      out.push({ t: "cs", v: m[1] }); i += m[0].length; continue;
    }
    if (c === "{") { out.push({ t: "g", v: balanced("{", "}") }); continue; }
    if (c === "[") { out.push({ t: "o", v: balanced("[", "]") }); continue; }
    if (c === "(") { out.push({ t: "c", v: balanced("(", ")") }); continue; }
    out.push({ t: "ch", v: c }); i++;
  }
  return out;
}
const MORE_TEXT = () => "more than " + TIKZ_LIMITS.LEX_TEXT / 2 ** 20 + " MiB of picture text read, \\foreach bodies expanded included";
// (the end of the {group} starting at j, or -1)
function skipGroup(s, j) {
  let d = 0;
  for (; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") { j++; continue; }
    if (c === "{") d++;
    else if (c === "}" && --d === 0) return j;
  }
  return -1;
}

// ------------------------------------------------------------------ math (pgfmath's common part): a parser, no eval
// numbers (with an optional unit: its value in pt), + - * / ^, unary minus, parentheses, functions in degrees as
// pgfmath's: sin cos tan, sqrt abs exp ln, min max, deg rad, pi, e. A non-finite result is a named problem.
const FUNCS = {
  sin: (x) => Math.sin((x * Math.PI) / 180), cos: (x) => Math.cos((x * Math.PI) / 180),
  tan: (x) => { const r = ((x % 180) + 180) % 180; if (Math.abs(r - 90) < 1e-9) fail("tan(" + fmtNum(x) + ") is infinite"); return Math.tan((x * Math.PI) / 180); },
  sqrt: (x) => { if (x < 0) fail("sqrt of a negative number (" + fmtNum(x) + ")"); return Math.sqrt(x); },
  abs: Math.abs, exp: (x) => Math.exp(x), ln: (x) => { if (x <= 0) fail("ln of " + fmtNum(x)); return Math.log(x); },
  deg: (x) => (x * 180) / Math.PI, rad: (x) => (x * Math.PI) / 180, round: (x) => Math.sign(x) * Math.round(Math.abs(x)), floor: Math.floor, ceil: Math.ceil,
  asin: (x) => { if (x < -1 || x > 1) fail("asin of " + fmtNum(x)); return (Math.asin(x) * 180) / Math.PI; },
  acos: (x) => { if (x < -1 || x > 1) fail("acos of " + fmtNum(x)); return (Math.acos(x) * 180) / Math.PI; },
  atan: (x) => (Math.atan(x) * 180) / Math.PI,
};
const FUNCS2 = { min: Math.min, max: Math.max, atan2: (y, x) => (Math.atan2(y, x) * 180) / Math.PI, mod: (a, b) => { if (b === 0) fail("mod by 0"); return a % b; }, pow: (a, b) => a ** b };

/** The value of a pgfmath expression (macros already replaced); `units`: whether it gave a unit (a dimension, in pt). */
export function evalMath(text) {
  const s = String(text).trim();
  if (s.length > TIKZ_LIMITS.EXPR_LEN) fail("an expression over " + TIKZ_LIMITS.EXPR_LEN + " characters");
  let i = 0, depth = 0, units = false, carry = null;
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const expr = () => { let v = term(); for (;;) { ws(); const c = s[i]; if (c === "+" || c === "-") { i++; const r = term(); v = c === "+" ? v + r : v - r; } else return v; } };
  const term = () => { let v = unary(); for (;;) { ws(); const c = s[i]; if (c === "*") { i++; v *= unary(); } else if (c === "/") { i++; const r = unary(); if (r === 0) fail("division by 0"); v /= r; } else return v; } };
  // (^ binds tighter than a sign, as pgfmath's: -2^2 is -4; its exponent may have a sign: 2^-1)
  const unary = () => { if (carry !== null) return power(); ws(); if (s[i] === "-") { i++; return -unary(); } if (s[i] === "+") { i++; return unary(); } return power(); };
  // (^ binds left to right in pgfmath: 2^3^2 is 64 (TeX Live 2025); an exponent may have a sign: 2^-1)
  const power = () => { let b = atom(); ws(); while (s[i] === "^") { i++; ws(); let sg = 1; while (s[i] === "-" || s[i] === "+") { if (s[i] === "-") sg = -sg; i++; ws(); } b = b ** (sg * atom()); ws(); } return b; };
  const atom = () => {
    if (carry !== null) { const c = carry; carry = null; return c; }
    ws();
    if (++depth > TIKZ_LIMITS.EXPR_DEPTH) fail("an expression nested over " + TIKZ_LIMITS.EXPR_DEPTH + " deep");
    try {
      if (s[i] === "(") { i++; const v = expr(); ws(); if (s[i] !== ")") fail("a ( without its ) in " + JSON.stringify(s)); i++; return v; }
      let m = /^(\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i.exec(s.slice(i));
      if (m) {
        i += m[0].length; let v = parseFloat(m[0]);
        ws();
        const u = /^(pt|cm|mm|in|bp|pc|sp|em|ex)(?![A-Za-z])/.exec(s.slice(i));
        if (u) { i += u[0].length; v *= UNITS[u[1]]; units = true; }
        return v;
      }
      m = /^[A-Za-z]+/.exec(s.slice(i));
      if (m) {
        const name = m[0]; i += name.length;
        if (name === "pi") return Math.PI;
        if (name === "e") return Math.E;
        ws();
        if (s[i] !== "(") fail("a name pgfmath doesn't know here: " + name);
        i++;
        const a = expr(); ws();
        if (s[i] === ",") {
          i++; const b = expr(); ws(); if (s[i] !== ")") fail("a function's ) missing in " + JSON.stringify(s)); i++;
          if (!Object.hasOwn(FUNCS2, name)) fail("a function the preview doesn't evaluate: " + name);
          return FUNCS2[name](a, b);
        }
        if (s[i] !== ")") fail("a function's ) missing in " + JSON.stringify(s)); i++;
        if (!Object.hasOwn(FUNCS, name)) fail("a function the preview doesn't evaluate: " + name);
        return FUNCS[name](a);
      }
      fail("an expression the preview can't read: " + JSON.stringify(s));
    } finally { depth--; }
  };
  // (a ) with no ( open, as pgfmath reads one: what is parsed so far becomes one operand and the parse goes on: (2)^2) is 4,
  //  1+2)*3 is 9 (TeX Live 2025's pgfmath))
  let v = expr(); ws();
  while (s[i] === ")") { i++; carry = v; v = expr(); ws(); }
  if (i < s.length) fail("an expression the preview can't read: " + JSON.stringify(s));
  if (!Number.isFinite(v)) fail("a value too large in " + JSON.stringify(s));
  return { v, units };
}

// ------------------------------------------------------------------ options: key=value lists, styles, colours
/** Split an option list at top-level commas (none inside {}, (), $...$). */
export function splitOptions(text) {
  // (braces group as TeX's do, whatever is inside them: {1+2)*\x} is one item; parentheses count only outside braces)
  const out = []; let bd = 0, pd = 0, cur = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\" && i + 1 < text.length) { cur += c + text[++i]; continue; }
    if (c === "{") bd++;
    else if (c === "}") bd--;
    else if (bd === 0 && c === "(") pd++;
    else if (bd === 0 && c === ")") pd--;
    if (c === "," && bd === 0 && pd === 0) { if (cur.trim()) out.push(cur.trim()); cur = ""; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const unbrace = (v) => { v = v.trim(); return v.startsWith("{") && v.endsWith("}") && skipGroup(v, 0) === v.length - 1 ? v.slice(1, -1).trim() : v; };

/** A colour expression (xcolor's: name, name!pct, name!pct!name, ...) as "rgb(r,g,b)", or null. */
// (a colour from xcolor's models, as CSS rgb() kept unrounded (a mix of it rounds once, at the end, as xcolor's), or null:
//  rgb, gray and cmyk in 0..1, RGB in 0..255, HTML six hex digits; cmyk as xcolor converts it, 1 - min(1, c + k))
function defineColor(model, spec) {
  const n = String(spec).split(",").map((x) => (/^\s*(\d+\.?\d*|\.\d+)\s*$/.test(x) ? +x : NaN)), ok = (k, max) => n.length === k && n.every((x) => x >= 0 && x <= max);
  const rgb = (v) => "rgb(" + v.map((x) => +x.toFixed(4)).join(",") + ")";
  if (model === "rgb" && ok(3, 1)) return rgb(n.map((x) => x * 255));
  if (model === "RGB" && ok(3, 255)) return rgb(n);
  if (model === "gray" && ok(1, 1)) return "gray(" + +n[0].toFixed(6) + ")";
  // (cmyk kept as cmyk: a tint of it mixes in its own model, white there 0,0,0,0, as xcolor's; converted when painted)
  if (model === "cmyk" && ok(4, 1)) return "cmyk(" + n.map((x) => +x.toFixed(6)).join(",") + ")";
  if (model === "HTML" && /^\s*[0-9A-Fa-f]{6}\s*$/.test(spec)) return "#" + spec.trim();
  return null;
}
export function colorRgb(spec, docColors = {}) {
  const c = mixed(spec, docColors);
  return c && "rgb(" + toModel(c, "rgb").map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255)).join(",") + ")";
}
// (a \colorlet's colour, unrounded and in its model, as defineColor gives one)
const letColor = (spec, docColors) => { const c = mixed(spec, docColors); return c && (c.m === "rgb" ? "rgb(" + c.v.map((x) => +(x * 255).toFixed(4)) : c.m + "(" + c.v.map((x) => +x.toFixed(6))) + ")"; };
// (a colour of the document's: \definecolor's model and spec, or a \colorlet's mix and the colours it names, as they were)
const specColor = ([model, spec, from]) => model === "let" ? letColor(spec, Object.fromEntries(Object.entries(from).map(([k, v]) => [k, specColor(v)]))) : defineColor(model, spec);
// (the mix itself, {m: its model, v: its values}, or null)
function mixed(spec, docColors) {
  const parts = String(spec).trim().split("!").map((x) => x.trim());
  // (each colour with its model, xcolor's: its grays in gray, cyan, magenta, yellow and olive in cmyk, the rest rgb)
  const base = (name) => {
    // (a document's or picture's own definition first: \definecolor{red}... replaces xcolor's red, as in TeX)
    if (Object.hasOwn(docColors, name)) return parseCss(docColors[name]);
    if (Object.hasOwn(BASE, name)) return Object.hasOwn(BASE_MODEL, name) ? BASE_MODEL[name] : { m: "rgb", v: BASE[name] };
    return null;
  };
  let c = base(parts[0]);
  if (!c) return null;
  // (a mix is in the first colour's model, the other converted to it, but a gray first takes the other's model; 100%
  //  keeps the first as it is, 0% takes the other as it is, as xcolor's)
  for (let k = 1; k < parts.length; k += 2) {
    const pct = Number(parts[k]);
    if (!(pct >= 0 && pct <= 100) || !/^\d+(\.\d+)?$/.test(parts[k])) return null;
    const other = k + 1 < parts.length ? base(parts[k + 1]) : BASE_MODEL.white;
    if (!other) return null;
    if (pct === 100) continue;
    if (pct === 0) { c = other; continue; }
    const m = c.m === "gray" ? other.m : c.m, a = toModel(c, m), b = toModel(other, m);
    c = { m, v: a.map((x, q) => (x * pct) / 100 + b[q] * (1 - pct / 100)) };
  }
  return c;
}
// (a document colour as the renderer keeps it, "rgb(r,g,b)" or "#rrggbb", as [0..1] components)
// (a path that is one rectangle on the axes, as its region [x0, y0, x1, y1], or null: moves, then straight lines only,
//  through exactly 4 distinct corners, each side along one axis, back to its start (by Z or a last line to it))
function axisRect(d) {
  const sub = d.replace(/^(M[^MLCZ]+)+(?=M)/, "");
  if (!/^M[^MLCZ]+(L[^MLCZ]+)+Z?$/.test(sub)) return null;
  const p = [...sub.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]).filter((q, k, a) => k === 0 || q[0] !== a[k - 1][0] || q[1] !== a[k - 1][1]);
  if (p.length === 5 && p[4][0] === p[0][0] && p[4][1] === p[0][1]) p.pop();
  if (p.length !== 4 || new Set(p.map((q) => q.join())).size !== 4) return null;
  if (!p.every((q, k) => { const o = p[(k + 1) % 4]; return (q[0] === o[0]) !== (q[1] === o[1]); })) return null;
  const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
// (xcolor's models of its own named colours, and its conversions: gray g is rgb (g,g,g) and cmyk (0,0,0,1-g); cmyk to
//  rgb 1 - min(1, c + k); rgb to cmyk with full undercolour removal, k = min(1 - r, 1 - g, 1 - b); rgb to gray
//  0.3r + 0.59g + 0.11b)
const BASE_MODEL = { white: { m: "gray", v: [1] }, black: { m: "gray", v: [0] }, gray: { m: "gray", v: [0.5] }, darkgray: { m: "gray", v: [0.25] }, lightgray: { m: "gray", v: [0.75] },
  cyan: { m: "cmyk", v: [1, 0, 0, 0] }, magenta: { m: "cmyk", v: [0, 1, 0, 0] }, yellow: { m: "cmyk", v: [0, 0, 1, 0] }, olive: { m: "cmyk", v: [0, 0, 1, 0.5] } };
function toModel(c, m) {
  if (c.m === m) return c.v;
  const rgb = c.m === "gray" ? [c.v[0], c.v[0], c.v[0]] : c.m === "cmyk" ? c.v.slice(0, 3).map((x) => 1 - Math.min(1, x + c.v[3])) : c.v;
  if (m === "rgb") return rgb;
  if (m === "gray") return [0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2]];
  if (c.m === "gray") return [0, 0, 0, 1 - c.v[0]];
  const k = Math.min(...rgb.map((x) => 1 - x));
  return [...rgb.map((x) => 1 - x - k), k];
}
function parseCss(css) {
  const cm = /^(cmyk|gray)\(([\d.,]+)\)$/.exec(css);
  if (cm) return { m: cm[1], v: cm[2].split(",").map(Number) };
  let m = /^rgb\((\d+(?:\.\d+)?),(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)\)$/.exec(css);
  if (m) return { m: "rgb", v: [m[1], m[2], m[3]].map((x) => +x / 255) };
  m = /^#([0-9a-fA-F]{6})$/.exec(css);
  if (m) return { m: "rgb", v: [0, 2, 4].map((k) => parseInt(m[1].slice(k, k + 2), 16) / 255) };
  return null;
}

// what loads arrows.meta, and positioning: libraries and packages, each measured (TeX Live 2025)
const BOTH = String.raw`:((tikz-|hep-)?feyn(hand|man)|quantikz2?|zx-calculus|bondgraphs|chemschemex|codeanatomy|istgame|kinematikz|lie-hasse|memorygraphs|milsymb|rank-2-roots|spectralsequences|tikz-(decofonts|imagelabels|network)|tikz(codeblocks|people)|tkz-(base|euclide|fct)|wargame(\.(chit|natoapp6c))?`;
const META = RegExp(BOTH + String.raw`|arrows\.meta|ext\.arrows|cd|nef|nfold|trackschematic\.(electrics|measures)|wargame\.hex|causets|chem(fig|formula|macros)|circuitikz|dynkin-diagrams|genealogytree|quiver|relaycircuit|scratch3?|tikz-(cd|trackschematic)|witharrows|yquant)$`);
const POSITIONING = RegExp(BOTH + String.raw`|positioning|ext\.positioning-plus|aiplans|bayesnet|chains|commutative-diagrams|switching-architectures|kodi|optikz|pgfgantt|prisma-flow-diagram|sa-tikz|schemabloc|tikz-(dependency|inet|opm|osci|page|palattice)|tkz-orm|todonotes|worldflags)$`);
// arrow tips TikZ names: ">" (to), "<", "|", ">>", ">>>", "Stealth", "Latex", "to", "latex", "stealth"
const TIPS = { ">": "to", "<": "to", to: "to", To: "to", "|": "bar", ">>": "to", "<<": "to", ">>>": "to", "<<<": "to", Stealth: "stealth", stealth: "stealth", Latex: "latex", latex: "latex", Triangle: "tri" };
// (which tips widen the picture's box across the line, #18040, pdflatex 3.1.11a: arrows.meta's (Stealth, Latex, Triangle,
//  and |, the default > and >> once arrows.meta is loaded), never the legacy ones (to,
//  stealth, latex). > and >> are the default tip (>=), single or doubled, read when the path is drawn, as TikZ reads it)
const LEGACY_TIPS = new Set(["to", "stealth", "latex"]);
// (a tip by name with its options, {Stealth[reversed]}: turned round, twice back again; marked by a NUL before its name)
const turnedTip = (name, opts) => ((opts ?? "").split(/[[\],]/).filter((x) => x.trim() === "reversed").length % 2 ? "\0" : "") + name, plainTip = (t) => t.replace(/^\0/, "");
// an arrow spec "a-b": its tips' names, each "" or one of TIPS, or null when it isn't one
function arrowSpec(o) {
  const m = /^([^-]*?)-([^-]*)$/.exec(o.replace(/\{\s*([A-Za-z]+)\s*(\[[^\]]*\])?\s*\}/g, (_, t, opts) => turnedTip(t, opts)));
  if (!m) return null;
  if (!m.slice(1).every((t) => t === "" || Object.hasOwn(TIPS, plainTip(t)))) return null;
  return { start: m[1], end: m[2] };
}

// ------------------------------------------------------------------ affine transforms [a b c d e f]: (x,y) -> (ax+cy+e, bx+dy+f)
const ID = [1, 0, 0, 1, 0, 0];
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const apply = (m, p) => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
const inverse = (m) => {
  const det = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(det) < 1e-12) fail("a transformation that flattens the picture (a scale of 0)");
  const [a, b, c, d, e, f] = m;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
};
const rot = (deg) => { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [c, s, -s, c, 0, 0]; };

// ------------------------------------------------------------------ the picture
class Picture {
  // the picture's colours: the document's, then its own \definecolor, local to the picture and to each scope, as TeX's
  // groups keep them (copied when first read, inside the picture's own error handling)
  // (the document's colours, each as \definecolor gave it when the renderer kept that: a cmyk or gray one mixes in its model)
  get colors() {
    if (!this._colors) {
      this._colors = Object.assign(Object.create(null), this.R?.colors || {});
      for (const [n, spec] of Object.entries(this.R?.colorSpecs || {})) { const c = specColor(spec); if (c) this._colors[n] = c; }
    }
    return this._colors;
  }
  set colors(v) { this._colors = v; }
  constructor(R, opts) {
    this.R = R; this.opts = opts || {};

    // name -> option text (.style). (TikZ's own every label: a label's box isn't drawn or filled because every node's is)
    this.styles = new Map([["every label", "draw=none,fill=none"]]); this.vars = [];   // (vars: the \foreach variables' values here)
    // (what was loaded, in the document "pkg:name" and "lib:name"; without a list, as if both libraries were)
    const has = (re) => !opts?.loads || [...opts.loads].some((l) => re.test(l));
    this.meta = has(META); this.positioning = has(POSITIONING);
    this.named = new Map();           // coordinate name -> canvas point
    this.paths = [];                  // drawn paths: {d: [[cmd, pts...]], st}
    this.clips = [];                  // clipping paths: {id, d, parent, rect}
    this.items = 0; this.expansions = 0; this.lexed = 0; this.optionText = 0;
    // (a test's window on the work: opts.trace.peak, the most text read or about to be made at any point, in bytes)
    this.trace = opts?.trace || null;
    this.box = null;                  // the bounding box in canvas pt
    this.markers = new Map();
    this.nodes = new Map();           // node name -> its geometry (canvas pt): {shape, c, hw, hh | r | rx, ry, os, base, edges}
    this.nodeList = [];               // nodes as drawn: {nd, name, lines, color, size}
    this.nodeCount = 0; this.nodeText = 0; this.labelHtml = 0; this.lastNode = null;
  }
  addBox(b) { this.box = this.box ? [Math.min(this.box[0], b[0]), Math.min(this.box[1], b[1]), Math.max(this.box[2], b[2]), Math.max(this.box[3], b[3])] : b; }
  // (every text read, the source's and each expansion's, counted in UTF-8 bytes: a body read again for each item is work
  //  again. foreach checks an expansion's size before it is made; this check is the backstop)
  peak(n) { if (this.trace) this.trace.peak = Math.max(this.trace.peak || 0, n); }
  lex(text) {
    const n = utf8Len(text);
    if (this.lexed + n > TIKZ_LIMITS.LEX_TEXT) fail(MORE_TEXT());
    this.lexed += n; this.peak(this.lexed);
    return lex(text);
  }
  count(n = 1) { if ((this.items += n) > TIKZ_LIMITS.ITEMS) fail("more than " + TIKZ_LIMITS.ITEMS + " path segments"); }

  // ---- state: a scope's transform and style
  base() {
    // (bb: the bounding box's frame, shared by everything drawn in this scope: frozen once a path is used as the
    //  bounding box; a scope has its own, starting as its parent's was)
    // (cf: the clip frame, a pgf scope's: a clip lasts until its {scope} or the picture ends, a \foreach pass's TeX group
    //  doesn't end it)
    return { bb: { frozen: false }, cf: { clip: null }, m: ID.slice(), x: [PT_PER_CM, 0], y: [0, PT_PER_CM], draw: null, fill: null, color: "rgb(0,0,0)", lw: 0.4, dash: null,
      dop: 1, fop: 1, top: null, arrows: { start: null, end: null }, defaultTip: "to", rounded: 0, cap: null, join: null, step: [PT_PER_CM, PT_PER_CM], doDraw: false, doFill: false,
      // (a node's: its separations in pt, shape, placement, text's font and colour; ndist: node distance, as lengths() reads it)
      isx: INNER_SEP, isy: INNER_SEP, osep: null, minw: 1, minh: 1, shape: "rectangle", anchor: null, placeShift: null, placeOf: null,
      pos: null, fsize: 1, family: null, text: null, align: null, name: null, ndist: lengths("1cm and 1cm"), labels: [], tshape: false };
  }
  // the options of a scope or path, applied left to right to a copy of `st`
  options(text, st, depth = 0) {
    if (depth > TIKZ_LIMITS.STYLE_DEPTH) fail("styles naming styles more than " + TIKZ_LIMITS.STYLE_DEPTH + " deep (a style that names itself?)");
    if ((this.optionText += utf8Len(text) + 32) > TIKZ_LIMITS.OPTION_TEXT) fail("options and styles past " + TIKZ_LIMITS.OPTION_TEXT + " bytes applied in all (styles naming styles many times over?)");
    for (const o of splitOptions(text)) {
      // (unseen: every node's options on a coordinate, which has no shape or text to show these; kept to be named if the
      //  coordinate's own options give it a shape)
      try { this.option(o, st, depth); } catch (e) { if (!st.unseen || !isTikzError(e) || !UNSEEN.test(o.trim())) throw e; st.unseen.push(e); }
    }
    return st;
  }
  // (f run in a TeX group: the styles it defines end with it. The table is copied only when one is defined)
  styleGroup(f) { const saved = this.styles, own = this.ownStyles; this.ownStyles = false; try { return f(); } finally { this.styles = saved; this.ownStyles = own; } }
  // (every picture/.style and the like: before the picture's, the scope's or the path's own options, as TikZ runs them)
  every(what, st) { const o = this.style("every " + what); if (o) this.options(o, st); }
  // a style's text where it is used: the variables of the \foreach passes around it have their values, as in TeX, where a
  // style of the document's or the picture's names them (the inner pass's first)
  // (one that declares variable=\x keeps its \x: the plot's own, as its points have it in the loop)
  style(name) { let s = this.styles.get(name); if (s && this.vars.length && s.includes("\\")) for (const v of this.vars) if (v.v !== "x" || !/(^|,)\s*variable\s*=\s*\{?\s*\\x(?![A-Za-z@])/.test(s)) s = this.putVar(s, v); return s; }
  // (a text with a \foreach's variable replaced. The text counts as read, checked against the total before the scan; then
  //  the result's size, from the text as it is now, in UTF-8 bytes: never over SRC_MAX, and never past what is left of the
  //  total, so no text is made that couldn't be read)
  putVar(text, { v, re, bytes, val }) {
    const size = utf8Len(text);
    if (this.lexed + size > TIKZ_LIMITS.LEX_TEXT) fail(MORE_TEXT());
    this.lexed += size; this.peak(this.lexed);
    // (a plot's point whose variable is this one keeps it: inside the plot it is the plot's, as in TeX; and a plot's
    //  variable= declaration in an option list keeps it, the plot's own name (a node's text "variable=\\t" is
    //  replaced, as any text))
    const keep = [...plotSpans(text, v), ...varDecls(text).filter((d) => d.v === v).map((d) => [d.a, d.b])].sort((x, y) => x[0] - y[0]);
    const pieces = outside(text, keep), uses = pieces.reduce((n, [a, b]) => n + (text.slice(a, b).match(re) || []).length, 0);
    if (!uses) return text;
    const next = size + uses * (utf8Len(val) - bytes);
    if (next > TIKZ_LIMITS.SRC_MAX) fail("a \\foreach body over " + TIKZ_LIMITS.SRC_MAX / 1024 + " KiB once its variables are replaced");
    if (this.lexed + next > TIKZ_LIMITS.LEX_TEXT) fail(MORE_TEXT());
    this.peak(this.lexed + next);
    let out = "";
    for (let k = 0; k < pieces.length; k++) { out += text.slice(pieces[k][0], pieces[k][1]).replace(re, () => val); if (k < keep.length) out += text.slice(keep[k][0], keep[k][1]); }
    return out;
  }
  option(o, st, depth) {
    // (an arrow whose tips have options, -{Latex[length=2mm]}: their = isn't the option's)
    const tips = o.includes("{") && !/^[^{]*=/.test(o) && arrowSpec(o);
    if (tips) { st.arrows = this.arrows(tips); return; }
    const eq = o.indexOf("=");
    const key = (eq < 0 ? o : o.slice(0, eq)).trim(), val = eq < 0 ? null : unbrace(o.slice(eq + 1));
    // a style's definition
    let m = /^([A-Za-z][\w ]*?)\/\.(style|append style)$/.exec(key);
    if (m) {
      if (val === null) fail("a .style without its definition");
      const name = m[1].trim();
      // (a key's .style replaces what it does; .append style adds to it: for use as bounding box, an append to the key
      //  itself (no .style of the document's before) is marked, so the key's own action still runs (BUILTIN))
      const app = m[2] === "append style";
      if (!this.ownStyles) { this.styles = new Map(this.styles); this.ownStyles = true; }
      this.styles.set(name, app && this.styles.has(name) ? this.styles.get(name) + "," + val : app && (name === "use as bounding box" || name === "clip") ? BUILTIN + val : val);
      return;
    }
    // (use as bounding box: the key itself, and a style appended to it as well (\tikzset{use as bounding box/.append
    //  style={draw}}), as TikZ runs both)
    // (a .style of the document's replaces the key: then only that style runs, below (Codex round 2 on #18032))
    // (clip: the path clips what follows it in its scope (\clip, \path[clip]), the path's own as use as bounding box, and
    //  as it, a document's .style of clip replaces it, an .append style runs after it)
    if (val === null && key === "clip" && !(this.styles.has(key) && !this.styles.get(key).startsWith(BUILTIN))) {
      st.clipPath = true;
      if (this.styles.has(key)) this.options(this.style(key).slice(BUILTIN.length), st, depth + 1);
      return;
    }
    if (val === null && key === "use as bounding box" && !(this.styles.has(key) && !this.styles.get(key).startsWith(BUILTIN))) {
      st.useAsBox = true;
      if (this.styles.has(key)) this.options(this.style(key).slice(BUILTIN.length), st, depth + 1);
      return;
    }
    if (val === null && this.styles.has(key)) { this.options(this.style(key), st, depth + 1); return; }
    if (val === null) {
      if (Object.hasOwn(WIDTHS, key)) { st.lw = WIDTHS[key]; return; }
      const dash = { solid: null, dashed: [3, 3], "densely dashed": [3, 2], "loosely dashed": [3, 6], dotted: ["lw", 2], "densely dotted": ["lw", 1], "loosely dotted": ["lw", 4], "dash dot": [3, 2, "lw", 2] };
      if (Object.hasOwn(dash, key)) { st.dash = dash[key]; return; }
      if (key === "draw") { st.doDraw = true; return; }
      if (key === "fill") { st.doFill = true; return; }
      if (key === "rounded corners") { st.rounded = 4; return; }
      if (key === "sharp corners") { st.rounded = 0; return; }
      if (key === "help lines") { st.color = colorRgb("gray"); st.draw = st.fill = st.text = null; st.lw = 0.2; return; }
      if (/^every (picture|scope|path)$/.test(key)) return;

      // (baseline with no value: the picture's y = 0 on the text's baseline)
      if (key === "baseline") { st.baseline = "0pt"; return; }
      if (key === "transform shape") { st.tshape = true; return; }
      // (SPEC.md §1.2–1.3: keep plot options in order and local to this option state. Prepend to shared history.)
      if (key === "smooth" || key === "sharp plot" || key === "smooth cycle") { st.plotKeys = { key, val, prev: st.plotKeys }; return; }
      if (SHAPES.has(key)) { st.shape = key; return; }
      if (Object.hasOwn(PLACES, key)) { this.place(st, key, null); return; }
      if (Object.hasOwn(POSITIONS, key)) { st.pos = POSITIONS[key]; return; }
      const a = arrowSpec(key);
      if (a) { st.arrows = this.arrows(a); return; }
      const c = colorRgb(key, this.colors);
      // (a colour sets the line's, the filling's and a node's text's: the last of draw=blue, red wins, and of text=blue, red)
      if (c) { st.color = c; st.draw = st.fill = st.text = null; return; }
      fail("an option the preview doesn't draw: " + key);
    }
    const num = () => evalMath(val).v, turn = (f) => this.turnBy(st, f);
    const dim = (unitless = 1) => { const r = evalMath(val); return r.units ? r.v : r.v * unitless; };
    // (plot's keys, kept as written, in order: tikz-plot.mjs reads them; the variable is a macro's name)
    if (key === "domain" || key === "samples" || key === "samples at" || key === "tension") { st.plotKeys = { key, val, prev: st.plotKeys }; return; }
    if (key === "variable") { const v = /^\\([A-Za-z]+)$/.exec(val.trim()); if (!v) fail("a plot variable the preview can't read: " + val); st.plotVar = v[1]; return; }
    if (Object.hasOwn(PLACES, key)) { this.place(st, key, val); return; }
    if ((m = /^(above|below|left|right) of$/.exec(key))) {
      // (the old form shifts from the other node's centre along this node's axes as they stand here, by the node distance
      //  as it is at the end (pdflatex 3.1.11a, measured))
      const [ux, uy] = PLACES[m[1]];
      st.anchor = "center"; st.placeOf = { name: nodeName(val), dir: null };
      turn((s) => [1, 0, 0, 1, ux * s.ndist[0].v, uy * s.ndist[0].v]); return;
    }
    switch (key) {
      case "anchor": st.anchor = anchorName(val); return;
      case "inner sep": st.isx = st.isy = Math.max(0, dim(1)); return;
      case "inner xsep": st.isx = Math.max(0, dim(1)); return;
      case "inner ysep": st.isy = Math.max(0, dim(1)); return;
      case "outer sep": st.osep = Math.max(0, dim(1)); return;
      case "minimum width": st.minw = Math.max(0, dim(1)); return;
      case "minimum height": st.minh = Math.max(0, dim(1)); return;
      case "minimum size": st.minw = st.minh = Math.max(0, dim(1)); return;
      case "shape": if (!SHAPES.has(val)) fail("a node shape the preview doesn't draw: " + val); st.shape = val; return;
      // (shapes.geometric's regular polygon: its sides, 3 or more, 5 unless set; its rotation in degrees, 0 unless set)
      case "regular polygon sides": { const n = num(val); if (!(Number.isInteger(n) && n >= 3 && n <= TIKZ_LIMITS.ITEMS)) fail("a regular polygon's sides the preview doesn't draw: " + val); st.polySides = n; return; }
      case "regular polygon rotate": st.polyRot = num(val); return;
      case "font": Object.assign(st, fontOf(val)); return;
      case "text": { const c = colorRgb(val, this.colors); if (!c) fail("a colour the preview doesn't know: " + val); st.text = c; return; }
      case "align": if (!/^(?:flush )?(left|right|center)$/.test(val)) fail("a node alignment the preview doesn't know: " + val); st.align = val.replace("flush ", ""); return;
      case "pos": st.pos = num(); return;
      case "name": st.name = nodeName(val); return;
      case "node distance": st.ndist = lengths(val); return;
      case "label": st.labels = [...st.labels, val]; return;
      case "text width": case "text height": case "text depth": case "pin": case "label distance":
        fail("a node's " + key + " isn't drawn by the preview yet");
      case "color": { const c = colorRgb(val, this.colors); if (!c) fail("a colour the preview doesn't know: " + val); st.color = c; st.draw = st.fill = st.text = null; return; }
      case "draw": { if (val === "none") { st.doDraw = false; return; } const c = colorRgb(val, this.colors); if (!c) fail("a colour the preview doesn't know: " + val); st.draw = c; st.doDraw = true; return; }
      case "fill": { if (val === "none") { st.doFill = false; return; } const c = colorRgb(val, this.colors); if (!c) fail("a colour the preview doesn't know: " + val); st.fill = c; st.doFill = true; return; }
      case "line width": st.lw = Math.max(0, Math.min(100, dim(1))); return;
      case "opacity": st.dop = st.fop = clamp01(num()); return;   // (both, so the last written of the three wins)
      case "draw opacity": st.dop = clamp01(num()); return;
      case "fill opacity": st.fop = clamp01(num()); return;
      case "text opacity": st.top = clamp01(num()); return;
      case "rounded corners": st.rounded = dim(1); if (!(Math.abs(st.rounded) < 16384)) fail("rounded corners of more than TeX's largest length, 16383.99pt"); return;
      case "line cap": if (!/^(butt|round|rect)$/.test(val)) fail("a line cap the preview doesn't draw: " + val); st.cap = val === "rect" ? "square" : val; return;
      case "line join": if (!/^(miter|round|bevel)$/.test(val)) fail("a line join the preview doesn't draw: " + val); st.join = val; return;
      case "dash pattern": {
        const p = []; const re = /(on|off)\s+([^ ]+(?:\s*(?:pt|cm|mm|in|bp))?)/g; let q;
        while ((q = re.exec(val))) p.push(Math.max(0, evalMath(q[2]).v));
        if (!p.length) fail("a dash pattern the preview can't read: " + val);
        st.dash = p; return;
      }
      case "scale": { const s = num(); turn(() => [s, 0, 0, s, 0, 0]); return; }
      case "xscale": { const s = num(); turn(() => [s, 0, 0, 1, 0, 0]); return; }
      case "yscale": { const s = num(); turn(() => [1, 0, 0, s, 0, 0]); return; }
      case "rotate": { const a = num(); turn(() => rot(a)); return; }
      case "xshift": { const d = dim(1); turn(() => [1, 0, 0, 1, d, 0]); return; }
      case "yshift": { const d = dim(1); turn(() => [1, 0, 0, 1, 0, d]); return; }
      case "shift": { const v = unbrace(val).replace(/^\((.*)\)$/s, "$1"); turn((s) => [1, 0, 0, 1, ...this.pointIn(v, s)]); return; }
      case "rotate around": {
        const mm = /^\s*([^:]+):\s*\((.*)\)\s*$/s.exec(val); if (!mm) fail("rotate around the preview can't read: " + val);
        const a = evalMath(mm[1]).v;
        turn((s) => { const p = this.pointIn(mm[2], s); return mul(mul([1, 0, 0, 1, ...p], rot(a)), [1, 0, 0, 1, -p[0], -p[1]]); }); return;
      }
      // (a length, or a vector: x={(1cm,0.3cm)})
      case "x": st.x = /^\(/.test(val) ? this.pointOf(val.slice(1, -1), st, { rel: true }) : [dim(PT_PER_CM), 0]; return;
      case "y": st.y = /^\(/.test(val) ? this.pointOf(val.slice(1, -1), st, { rel: true }) : [0, dim(PT_PER_CM)]; return;
      case "step": { if (/^\(/.test(val)) { const p = this.pointOf(val.slice(1, -1), st, { rel: true }); st.step = [Math.abs(p[0]), Math.abs(p[1])]; } else { const v = Math.abs(dim(PT_PER_CM)); st.step = [v, v]; } return; }
      case ">": { const v = val.replace(/^\{|\}$/g, ""), t = v.replace(/\[.*$/, "").trim(); if (!Object.hasOwn(TIPS, t)) fail("an arrow tip the preview doesn't draw: " + t); st.defaultName = turnedTip(t, v.slice(t.length)); return; }
      // (the picture's baseline: a y as a dimension, or a point's y, read when the picture ends (svg), so the current
      //  bounding box and every node are known)
      case "baseline": st.baseline = val; return;
      case "arrows": { const a = arrowSpec(val); if (!a) fail("arrows the preview can't read: " + val); st.arrows = this.arrows(a); return; }
      default:
        fail("an option the preview doesn't draw: " + key);
    }
  }

  // a transform option: f gives its matrix from the state it is read in. A node's are kept too (moves), to be read again
  // once its point is known: a shift's named points and x and y vectors are then the node's own (pdflatex 3.1.11a,
  // measured); until then st.m holds how they turn and stretch it
  turnBy(st, f) { st.m = mul(st.m, f(st)); st.moves?.push(f); }
  // a shift's or a turn's point, a named one too, where st stands
  pointIn(t, st) { const p = this.pointOf(t, st); this.lastNode = null; return p; }

  // ---- coordinates: the text inside (...), as a user-space point in pt before the transform
  // rel: a vector (+/++, x=, y=): no named points
  pointOf(text, st, { rel = false } = {}) {
    const t = text.trim();
    let m;
    if (/^\$.*\$$/s.test(t)) { const r = this.calc(t.slice(1, -1), st); this.lastNode = null; return r; }
    if ((m = /^([A-Za-z][\w ]*?)(?:\.(\w[\w ]*))?$/.exec(t)) && !/^\d/.test(t) && !t.includes(",") && !t.includes(":")) {
      if (rel) fail("a named point where a vector is needed: " + t);
      const nd = this.nodes.get(m[1].trim());
      if (nd && m[2] !== undefined) return apply(inverse(st.m), this.anchorPt(nd, anchorName(m[2].trim())));
      if (nd) { if (nd.shape !== "coordinate") this.lastNode = nd; return apply(inverse(st.m), nd.c); }
      if (m[2] !== undefined) fail("an anchor of a point not defined before it is used: (" + t + ")");
      if (!this.named.has(m[1].trim())) fail("a point not defined before it is used: (" + t + ")");
      return apply(inverse(st.m), this.named.get(m[1].trim()));
    }
    // polar: angle:radius
    let d = 0, k = -1;
    let bd = 0;
    for (let i = 0; i < t.length; i++) { const c = t[i]; if (c === "{") bd++; else if (c === "}") bd--; else if (bd === 0 && c === "(") d++; else if (bd === 0 && c === ")") d--; else if (bd === 0 && d === 0 && c === ":" && k < 0) k = i; }
    if (k >= 0) {
      const a = evalMath(unbrace(t.slice(0, k))).v, rr = evalMath(unbrace(t.slice(k + 1)));
      const c = rr.v * Math.cos((a * Math.PI) / 180), sn = rr.v * Math.sin((a * Math.PI) / 180);
      // (with a unit, in the canvas's own pt; without, along the x and y vectors, as pgf's \pgfpointpolarxy)
      return checkPt(rr.units ? [c, sn] : [c * st.x[0] + sn * st.y[0], c * st.x[1] + sn * st.y[1]]);
    }
    const parts = splitOptions(t);
    if (parts.length !== 2) fail("a coordinate the preview can't read: (" + t + ")");
    const xs = evalMath(unbrace(parts[0])), ys = evalMath(unbrace(parts[1]));
    const x = xs.units ? [xs.v, 0] : [xs.v * st.x[0], xs.v * st.x[1]];
    const y = ys.units ? [0, ys.v] : [ys.v * st.y[0], ys.v * st.y[1]];
    return checkPt([x[0] + y[0], x[1] + y[1]]);
  }
  // the calc library's two forms: (A)!t!(B) and (A)+(B) / (A)-(B)
  calc(t, st) {
    const parts = [];
    const re = /\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g; let m, last = 0;
    const ops = [];
    while ((m = re.exec(t))) { ops.push(t.slice(last, m.index).trim()); parts.push(m[1]); last = re.lastIndex; }
    const tail = t.slice(last).trim();
    if (parts.length === 2 && /^!(.+)!$/.test(ops[1]) && !ops[0] && !tail) {
      const a = this.pointOf(parts[0], st), b = this.pointOf(parts[1], st), f = evalMath(ops[1].slice(1, -1)).v;
      return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
    }
    if (parts.length >= 1 && !ops[0] && !tail && ops.slice(1).every((o) => o === "+" || o === "-")) {
      let p = this.pointOf(parts[0], st);
      for (let q = 1; q < parts.length; q++) { const v = this.pointOf(parts[q], st, { rel: /^[\d.+-]/.test(parts[q].trim()) || parts[q].includes(",") }); p = ops[q] === "+" ? [p[0] + v[0], p[1] + v[1]] : [p[0] - v[0], p[1] - v[1]]; }
      return p;
    }
    fail("a calc expression the preview doesn't draw: ($" + t + "$)");
  }

  // ---- the commands, from the token list: toks[lo..hi) (a scope's own range, not a copy); depth: \foreach's nesting,
  // sdepth: the scopes'
  run(toks, st, depth = 0, lo = 0, hi = toks.length, sdepth = 0) {
    let i = lo;
    while (i < hi) {
      const tk = toks[i];
      if (tk.t === "ch" && tk.v === ";") { i++; continue; }
      // (\par, a blank line in the picture or written: nothing to TikZ between its commands)
      if (tk.t === "cs" && tk.v === "par") { i++; continue; }
      if (tk.t !== "cs") fail(tk.t === "ch" ? "text the preview can't read in a picture: " + tk.v : "a group the preview can't read in a picture");
      const name = tk.v;
      i++;
      if (name === "draw" || name === "fill" || name === "filldraw" || name === "path" || name === "clip" || name === "shade" || name === "shadedraw" || name === "pattern") {
        if (name === "shade" || name === "shadedraw" || name === "pattern") fail("\\" + name + " isn't drawn by the preview yet");
        const end = toEnd(toks, i, hi);
        // (\clip is \path[clip], the key's style and all)
        if (name === "clip") this.path("path", [{ t: "o", v: "clip" }, ...toks.slice(i, end)], st);
        else this.path(name, toks.slice(i, end), st);
        i = end + 1;
      } else if (name === "useasboundingbox") {
        // (\path[use as bounding box]: its path joins the box, not drawn, and the box is fixed from then on in this scope)
        const end = toEnd(toks, i, hi);
        this.path("path", [{ t: "o", v: "use as bounding box" }, ...toks.slice(i, end)], st);
        i = end + 1;
      } else if (name === "coordinate") {
        const end = toEnd(toks, i, hi);
        this.coordinate(toks.slice(i, end), st);
        i = end + 1;
      } else if (name === "node") {
        const end = toEnd(toks, i, hi);
        const [spec, j] = this.nodeSpec(toks, i, end, "node");
        if (j < end) fail("a \\node followed by more than its text isn't drawn by the preview yet");
        // (every path's style is run in the node's group: what it defines ends with the node)
        this.styleGroup(() => { const ps = this.pathState("path", st); this.node(spec, ps, { at: spec.at ?? "0,0" }); this.fixBox(ps); });
        i = end + 1;
      } else if (name === "definecolor") {
        // (\definecolor{name}{model}{spec}, xcolor's: rgb, RGB, gray, HTML or cmyk; anything else is named, not guessed)
        const a = toks.slice(i, i + 3);
        if (a.length < 3 || a.some((t) => t.t !== "g")) fail("a \\definecolor the preview can't read");
        const nm = a[0].v.trim(), c = defineColor(a[1].v.trim(), a[2].v);
        if (!nm || nm.includes("!") || !c) fail("a \\definecolor the preview doesn't draw: {" + nm + "}{" + a[1].v.trim() + "}");
        this.colors[nm] = c;
        i += 3;
      } else if (name === "colorlet") {
        const a = toks.slice(i, i + 2), nm = a[0]?.v?.trim(), c = a.length === 2 && a.every((t) => t.t === "g") ? letColor(a[1].v, this.colors) : null;
        if (!nm || nm.includes("!") || !c) fail("a \\colorlet the preview doesn't draw");
        this.colors[nm] = c;
        i += 2;
      } else if (name === "matrix" || name === "pic" || name === "graph") {
        fail("\\" + name + " isn't drawn by the preview yet");
      } else if (name === "foreach") {
        i = this.foreach(toks, i, st, depth, hi, sdepth);
      } else if (name === "begin") {
        const env = toks[i]?.t === "g" ? toks[i].v.trim() : "";
        if (env !== "scope") fail(env ? "the " + env + " environment inside a picture isn't drawn by the preview yet" : "\\begin without its name");
        if (sdepth >= TIKZ_LIMITS.SCOPE_DEPTH) fail("scopes inside scopes more than " + TIKZ_LIMITS.SCOPE_DEPTH + " deep");
        // (the scope's styles and transform stay in it: the style table as it was, back after it)
        const saved = this.styles, own = this.ownStyles, savedColors = { ...this.colors }; this.ownStyles = false;
        let j = i + 1, inner = { ...st, arrows: { ...st.arrows }, bb: { frozen: !!st.bb?.frozen }, cf: { clip: st.cf?.clip } };
        this.every("scope", inner);
        if (toks[j]?.t === "o") { inner = this.options(toks[j].v, inner); j++; }
        // (the matching \end{scope})
        let d = 1, k = j;
        for (; k < hi; k++) {
          if (toks[k].t === "cs" && toks[k].v === "begin" && toks[k + 1]?.t === "g" && toks[k + 1].v.trim() === "scope") d++;
          if (toks[k].t === "cs" && toks[k].v === "end" && toks[k + 1]?.t === "g" && toks[k + 1].v.trim() === "scope" && --d === 0) break;
        }
        if (k >= hi) fail("a scope without its \\end{scope}");
        try { this.run(toks, inner, depth, j, k, sdepth + 1); } finally { this.styles = saved; this.ownStyles = own; this.colors = savedColors; }
        i = k + 2;
      } else if ((name === "label" || name === "nocite") && toks[i]?.t === "g") {
        this.opts.label?.("\\" + name + "{" + toks[i++].v + "}");
      } else if (name === "tikzset") {
        if (toks[i]?.t !== "g") fail("\\tikzset without its {...}");
        this.options(toks[i].v, st); i++;
      } else if (name === "pgfmathsetmacro") {
        fail("\\pgfmathsetmacro outside \\foreach isn't drawn by the preview yet");
      } else fail("\\" + name + " isn't drawn by the preview yet");
    }
  }

  coordinate(toks, st0) {
    return this.styleGroup(() => {
      // (a node of no size: its options move it as a node's do, and its labels are drawn)
      const st = this.pathState("path", st0);
      let [spec, i] = this.nodeSpec(toks, 0, toks.length, "coordinate");
      // (one with no name is only its labels, at the origin: TeX takes no at (...) there)
      if (!spec.name && (spec.at !== null || toks[i]?.t === "c")) fail(toks[i]?.t === "c" ? "a coordinate name the preview can't use: " + toks[i].v.trim() : "\\coordinate without its (name)");
      // (options after its name are its path's, which draws nothing; an empty {} and a \par do nothing)
      if (spec.name) while (i < toks.length && (toks[i].t === "o" || (toks[i].t === "g" && !toks[i].v.trim()) || (toks[i].t === "cs" && toks[i].v === "par"))) i++;
      if (i < toks.length) fail("\\coordinate (" + spec.name + ") followed by more than its at (...) isn't drawn by the preview yet");
      this.nodeCount--;   // (not one of the counted nodes: it has no text; its labels are)
      this.node(spec, st, { at: spec.at ?? "0,0" });
      this.fixBox(st);
    });
  }

  // \foreach \x in {list} body, or \foreach \x/\y in {a/b, ...}; the body a {group} or one command up to its ;
  foreach(toks, i, st, depth, hi, sdepth) {
    if (depth >= TIKZ_LIMITS.FOREACH_DEPTH) fail("\\foreach inside \\foreach more than " + TIKZ_LIMITS.FOREACH_DEPTH + " deep");
    const vars = [];
    while (toks[i]?.t === "cs") { vars.push(toks[i].v); i++; if (toks[i]?.t === "ch" && toks[i].v === "/") i++; else break; }
    if (!vars.length) fail("\\foreach without its \\variable");
    if (toks[i]?.t === "o") fail("\\foreach's options (evaluate, count, ...) aren't drawn by the preview yet");
    if (!(toks[i]?.t === "ch" && toks[i].v === "i" && toks[i + 1]?.v === "n")) fail("\\foreach without in");
    i += 2;
    if (toks[i]?.t !== "g") fail("\\foreach without its {list}");
    const list = expandList(toks[i].v);
    i++;
    let body, next;
    if (toks[i]?.t === "g") { body = toks[i].v; next = i + 1; }
    else {
      const end = bodyEnd(toks, i, hi);
      // (an unbraced body is \pgffor@next's argument, which can't hold a paragraph: TeX stops at a \par or a blank line in
      //  it, "Paragraph ended before \pgffor@next was complete" (Codex on #18562); in braces it may)
      for (let k = i; k <= end; k++) if (toks[k].t === "cs" && toks[k].v === "par") fail("a paragraph (\\par or a blank line) inside an unbraced \\foreach body, which TeX stops at: put the body in braces");
      body = srcOf(toks.slice(i, end + 1)); next = end + 1;
    }
    const res = vars.map((v) => new RegExp("\\\\" + v.replace(/[^A-Za-z@]/g, (c) => "\\" + c) + "(?![A-Za-z@])", "g"));
    for (const item of list) {
      if (++this.expansions > TIKZ_LIMITS.EXPAND) fail("\\foreach bodies expanded more than " + TIKZ_LIMITS.EXPAND + " times");
      const vals = splitSlash(item, vars.length);
      // (each variable replaced in turn, as TeX would: a value naming a later variable is expanded too)
      const set = vars.map((v, q) => ({ v, re: res[q], bytes: utf8Len("\\" + v), val: vals[q] })), outer = this.vars;
      let text = body;
      for (const v of set) text = this.putVar(text, v);
      // (each pass its own group, as in TeX: a box fixed inside it is fixed only there)
      // (\definecolor in it is the pass's too; a clip isn't: it holds until its scope ends, as pgf's)
      const savedColors = Object.assign(Object.create(null), this.colors);
      this.vars = [...set, ...outer];
      try { this.styleGroup(() => this.run(this.lex(text), { ...st, bb: { frozen: !!st.bb?.frozen } }, depth + 1, 0, undefined, sdepth)); } finally { this.colors = savedColors; this.vars = outer; }
    }
    return next;
  }

  // ---- a path: its options, then its operations
  path(cmd, toks, st0) { return this.styleGroup(() => this.path1(cmd, toks, st0)); }
  // (every path's style, then the command's own: \draw draws though every path says draw=none, as \path[draw] does.
  //  \node and \coordinate are \path node and \path coordinate, so every path is theirs too)
  pathState(cmd, st0) {
    const st = { ...st0, arrows: { ...st0.arrows }, useAsBox: false, clipPath: false, doDraw: false, doFill: false };
    this.every("path", st);
    if (cmd === "draw" || cmd === "filldraw") st.doDraw = true;
    if (cmd === "fill" || cmd === "filldraw") st.doFill = true;
    return st;
  }
  path1(cmd, toks, st0) {
    // (use as bounding box is the path's own: its options' (or \useasboundingbox's), never a scope's or the picture's)
    let st = this.pathState(cmd, st0);
    let i = 0;
    // (the path's option groups, with any \par between them: skipped, as TikZ does, Codex on #18562)
    for (;;) {
      if (toks[i]?.t === "o") { st = this.options(toks[i].v, st); i++; } else if (toks[i]?.t === "cs" && toks[i].v === "par") i++; else break;
    }
    const segs = [];         // [["M", p], ["L", p], ["C", c1, c2, p], ["Z"]] in user space
    let cur = null, ref = null, start = null, first = [0, 0], lastSeg = null, curNode = null, pen = null, noStart = false;
    // (curNode: the node whose name, (A), the path is at: a line to it ends at its border, toward the line's other end, and
    //  the one from it starts there, a part of its own; anything else goes on from its centre.
    //  lastSeg: what TikZ measures a pos along, its ends as cut at the borders: the last line, curve, arc, corner (-|),
    //  closing line or a rectangle's diagonal; a move, circle, grid, plot or finished to leaves it as it was, and before
    //  any it is the origin. start: where the part drawn started, where cycle closes to; first: where TikZ's own closing
    //  line, a pos after cycle, goes: a circle, grid, plot or to doesn't move it. later: the path's nodes, to draw after it)
    const later = [];
    const C = (p) => apply(st.m, p), U = (q) => apply(inverse(st.m), q);
    const jump = (p) => { const l = segs[segs.length - 1]; if (l && l[0] === "M") l[1] = p; else segs.push(["M", p]); start = p; pen = null; this.count(); };
    const move = (p, nd) => { segs.push(["M", p]); cur = ref = start = p; curNode = nd || null; pen = null; this.count(); };
    // (after a rectangle or a circle, a part of its own, the path goes on from its corner or its centre)
    const lift = () => { if (curNode) { jump(first = cur); curNode = null; } else if (pen) { segs.push(["M", start = pen]); pen = null; this.count(); } };
    // (from a node, the border's point toward a canvas point, a part of its own there)
    const leave = (toward) => { if (!curNode) { lift(); return cur; } const a = U(this.border(curNode, toward)); curNode.edges.push(this.paths.length); jump(first = a); return a; };
    const reach = (nd, p, from) => { if (!nd) return p; nd.edges.push(this.paths.length); return U(this.border(nd, from)); };
    const line = (p, nd) => {
      if (!cur) fail("a path that draws before it starts");
      const from = curNode ? curNode.c : C(cur), a = leave(nd ? nd.c : C(p)), b = reach(nd, p, from);
      segs.push(["L", b]); lastSeg = ["L", a, b]; cur = p; curNode = nd || null; this.count();
    };
    const curve = (c1, c2, p, nd) => { const a = leave(C(c1)), b = reach(nd, p, C(c2)); segs.push(["C", c1, c2, b]); lastSeg = ["C", a, c1, c2, b]; cur = p; curNode = nd || null; this.count(); };
    // a coordinate token at k: [point, next index]; + and ++ relative to the reference point
    const coordAt = (k) => {
      let mode = 0;
      if (toks[k]?.t === "ch" && toks[k].v === "+") { mode = 1; k++; if (toks[k]?.t === "ch" && toks[k].v === "+") { mode = 2; k++; } }
      if (toks[k]?.t !== "c") return null;
      let p;
      this.lastNode = null;
      if (mode) { if (!ref) { if (noStart) fail("a relative point with nothing before it"); ref = [0, 0]; } const v = this.pointOf(toks[k].v, st, { rel: true }); p = [ref[0] + v[0], ref[1] + v[1]]; }
      else p = this.pointOf(toks[k].v, st);
      const nd = this.lastNode; this.lastNode = null;
      return [checkPt(p), k + 1, mode, nd];
    };
    const settle = (p, mode) => { if (mode !== 1) ref = p; };
    // (nodes written inside an operation, -- node {x} (B): midway along the segment it makes, unless they say where)
    let inlined = [];
    const inline = (k) => {
      for (;;) {
        const kind = ["node", "coordinate"].find((w) => isWord(toks, k, w));
        if (!kind) return k;
        const [spec, j] = this.nodeSpec(toks, k + kind.length, toks.length, kind); inlined.push(spec); k = j;
      }
    };
    const put = (spec, mid) => this.node(spec, st, { path: { spec, cur, seg: lastSeg, mid }, later });
    const placeInline = () => { for (const spec of inlined) put(spec, true); inlined = []; };
    // (SPEC.md §1.1–1.3: inline points or a function at each sample, joined by lines or a smooth curve)
    const plot = (k, lineFirst) => { const sg = lastSeg, r = plotOn(k, lineFirst); lastSeg = sg; return r; };
    const plotOn = (k, lineFirst) => {
      let ps = st;
      if (toks[k]?.t === "o") { ps = this.options(toks[k].v, { ...st, arrows: { ...st.arrows } }); k++; }
      const keys = [];
      for (let opt = ps.plotKeys; opt; opt = opt.prev) keys.push([opt.key, opt.val]);
      keys.reverse();
      // (the plot's own options transform its points (plot[yshift=1cm]); the path is drawn in the enclosing one's space)
      const local = ps.m === st.m ? null : mul(inverse(st.m), ps.m);
      let lastPoint;
      const at = (p) => { lastPoint = p; return checkPt(local ? apply(local, p) : p); };
      const pts = [];
      if (isWord(toks, k, "coordinates")) {
        k += 11;
        if (toks[k]?.t !== "g") fail("plot coordinates without its {...}");
        // (cycle-rel-last-then-rel and cycle-relrel-then-rel: both + and ++ use the reference
        //  from before the plot, or the origin when the plot starts the path)
        const plotRef = ref ?? [0, 0];
        let relative = false;
        for (const t of this.lex(toks[k].v)) {
          if (t.t === "ch" && t.v === "+") { relative = true; continue; }
          if (t.t !== "c") { if (!(t.t === "ch" && /\s/.test(t.v))) fail("plot coordinates with something not a point: " + JSON.stringify(srcOf([t]))); continue; }
          const p = this.pointOf(t.v, ps, { rel: relative });
          pts.push(at(relative ? [plotRef[0] + p[0], plotRef[1] + p[1]] : p));
          relative = false;
        }
        k++;
      } else if (toks[k]?.t === "c") {
        // (the variable's values: tikz-plot.mjs's plotSamples, from the domain, samples and samples at given)
        const v = ps.plotVar ?? "x", text = toks[k].v, re = new RegExp("\\\\" + v + "(?![A-Za-z])", "g");
        const xs = plotSamples(keys,
          { num: (t) => evalMath(t).v, fail, expand: (list) => expandList(list, TIKZ_LIMITS.ITEMS, "a plot") });
        // (fn-at-sum-square and fn-at-neg-square: the sample is written in as text before applying operators)
        for (const x of xs) {
          const expr = text.replace(re, () => x);
          pts.push(at(this.pointOf(plotMath(expr), ps)));
        }
        k++;
      } else if (isWord(toks, k, "function") || isWord(toks, k, "file")) fail("plot " + (isWord(toks, k, "file") ? "file" : "function") + " (gnuplot or a data file) isn't drawn by the preview");
      else fail("plot without its points");
      // (an empty plot, coordinates {}, after a point: nothing drawn and the current point kept, but the reference for
      //  + and ++ after it is the origin, as TikZ's output has it: (1,0) plot coordinates {} -- +(0,1) ends at (0,1).
      //  One that starts the path leaves no point, as before: a relative point after it is said, not guessed)
      if (!pts.length) { if (cur) ref = [0, 0]; else noStart = true; return k; }
      // (lines, or a smooth curve: tikz-plot.mjs's plotHandler and smoothCurve; a closed one is a part of its own, closed)
      const hd = plotHandler(keys, { num: (t) => evalMath(t).v, fail });
      const cycle = hd.kind === "smooth cycle";
      // (cycle2-then-line, line-cycle2-line: two points make no curve, but its second point starts the next line)
      if (cycle && pts.length < 3) {
        if (pts.length === 2 && k < toks.length) move(pts[1]);
        ref = lastPoint;
        return k;
      }
      if (hd.kind === "smooth" && pts.length === 1 && !(lineFirst && cur) && k === toks.length) return k;
      // (the closed curve starts at the second point, as in the coords-*-cycle corpus cases)
      if (curNode) lift();
      if (lineFirst && cur && !cycle) { line(pts[0]); placeInline(); } else move(pts[cycle ? 1 : 0]);
      if (hd.kind === "lines") for (const p of pts.slice(1)) line(p);
      else {
        const sc = smoothCurve(pts, hd.tension, hd.kind === "smooth cycle");
        for (const sg of sc.segments) curve(checkPt(sg.c1), checkPt(sg.c2), checkPt(sg.to));
        if (sc.close) {
          segs.push(["Z"]); cur = start; this.count();
          // (cycle-then-abs and cycle-then-rel: draw from the second point, resolve offsets from the last)
          if (k < toks.length) move(cur);
        }
      }
      // (smooth-rel-last-then-rel: the final input point supplies the next relative offset,
      //  in the enclosing path's coordinates before applying the plot's local transform)
      ref = lastPoint;
      return k;
    };
    while (i < toks.length) {
      const tk = toks[i];
      // (\par, a blank line, where the path reads its next operation: skipped, as TikZ's own parser does (#18035).
      //  Not inside an operation: after -- or controls TeX wants the point, and the preview names the path unread)
      if (tk.t === "cs" && tk.v === "par") { i++; continue; }
      const c = coordAt(i);
      if (c) { const was = ref; move(c[0], c[3]); if (!c[3]) first = c[0]; if (c[2] === 1) ref = was; settle(c[0], c[2]); i = c[1]; continue; }
      if (tk.t === "ch" && tk.v === "-" && toks[i + 1]?.t === "ch" && toks[i + 1].v === "-") {
        i += 2;
        i = inline(i);
        // (what follows it goes on from the part's start read as TikZ reads it, its place on the page taken as a point of
        //  the path's own: the same place in a picture that isn't scaled, shifted or turned)
        if (/^cycle(?![a-z])|^cycle(node|coordinate|to|arc|circle|ellipse|rectangle|grid|plot)/.test(toks.slice(i, i + 16).map((t) => (t.t === "ch" ? t.v : " ")).join(""))) {
          if (!cur) fail("a path that draws before it starts");
          lift(); segs.push(Object.assign(["Z"], { cycle: !start || Math.hypot(cur[0] - C(start)[0], cur[1] - C(start)[1]) > 1e-6 })); lastSeg = ["L", cur, first]; cur = ref = start && C(start); placeInline(); i += 5; this.count(); continue;
        }
        if (isPlot(toks, i)) { i = plot(i + 4, true); continue; }
        const q = coordAt(i); if (!q) fail("-- without the point after it");
        line(q[0], q[3]); placeInline(); settle(q[0], q[2]); i = q[1]; continue;
      }
      if (tk.t === "ch" && (tk.v === "|" || tk.v === "-") && toks[i + 1]?.t === "ch" && (toks[i + 1].v === "-" || toks[i + 1].v === "|") && tk.v !== toks[i + 1].v) {
        const vfirst = tk.v === "|"; i += 2;
        i = inline(i);
        if (!cur) fail("a path that draws before it starts");
        const q = coordAt(i); if (!q) fail((vfirst ? "|-" : "-|") + " without the point after it");
        const mid = vfirst ? [cur[0], q[0][1]] : [q[0][0], cur[1]];
        line(mid); const one = lastSeg; line(q[0], q[3]);
        lastSeg = ["LL", one, lastSeg]; placeInline(); settle(q[0], q[2]); i = q[1]; continue;
      }
      if (tk.t === "ch" && tk.v === "." && toks[i + 1]?.v === ".") {
        i += 2;
        if (!isWord(toks, i, "controls")) fail(".. without controls");
        i += 8;
        // (+ in the first control is from the point the curve starts at, a + point too)
        const from = ref; ref = cur ?? ref; const a = coordAt(i); ref = from; if (!a) fail(".. controls without its point");
        let c1 = a[0], c2 = a[0]; i = a[1];
        // (in "+(...)" form the first control is relative to the start, the second to the end: resolved below)
        let second = null;
        if (isWord(toks, i, "and")) { i += 3; second = i; const b = coordAt(i); if (!b) fail("controls ... and without its point"); c2 = b[0]; i = b[1]; }
        if (!(toks[i]?.v === "." && toks[i + 1]?.v === ".")) fail(".. controls without its closing ..");
        i += 2;
        const e = coordAt(i); if (!e) fail(".. controls .. without its end point");
        if (second !== null && toks[second]?.v === "+") { const v = this.pointOf(toks[second + (toks[second + 1]?.v === "+" ? 2 : 1)].v, st, { rel: true }); c2 = [e[0][0] + v[0], e[0][1] + v[1]]; }
        curve(c1, c2, e[0], e[3]); settle(e[0], e[2]); i = e[1]; continue;
      }
      if (isWord(toks, i, "rectangle")) {
        i = inline(i + 9); const q = coordAt(i); if (!q) fail("rectangle without its corner");
        const a = cur, b = q[0], was = ref;
        if (!a) fail("rectangle with nothing before it");
        // (as pgf draws it: up the first side, so a rectangle and a circle in one path leave a hole, nonzero)
        if (curNode) lift();
        move(a); line([a[0], b[1]]); line(b); line([b[0], a[1]]); segs.push(["Z"]);
        cur = pen = first = b; lastSeg = ["D", a, b]; placeInline(); ref = was; settle(b, q[2]); i = q[1]; continue;
      }
      if (isWord(toks, i, "circle") || isWord(toks, i, "ellipse")) {
        const isC = isWord(toks, i, "circle"); i += isC ? 6 : 7;
        let rx, ry;
        if (toks[i]?.t === "o") {
          const o = Object.fromEntries(splitOptions(toks[i].v).map((x) => { const e = x.indexOf("="); return [x.slice(0, e).trim(), unbrace(x.slice(e + 1))]; }));
          const r = (v, axis) => { const z = evalMath(v); return z.units ? z.v : z.v * Math.hypot(...(axis ? st.y : st.x)); };
          if (o.radius !== undefined) rx = ry = r(o.radius, 0);
          if (o["x radius"] !== undefined) rx = r(o["x radius"], 0);
          if (o["y radius"] !== undefined) ry = r(o["y radius"], 1);
          if (rx === undefined || ry === undefined) fail("a circle's options the preview can't read: " + toks[i].v);
          i++;
        } else if (toks[i]?.t === "c") {
          const v = toks[i].v, parts = v.split(/\s+and\s+/);
          const r = (w, axis) => { const z = evalMath(unbrace(w)); return z.units ? z.v : z.v * Math.hypot(...(axis ? st.y : st.x)); };
          if (parts.length === 2) { rx = r(parts[0], 0); ry = r(parts[1], 1); } else { rx = r(v, 0); ry = isC ? r(v, 1) : rx; }
          i++;
        } else fail((isC ? "circle" : "ellipse") + " without its radius");
        if (!cur) fail("a circle with nothing before it");
        if (curNode) lift();
        const ctr = cur, sg = lastSeg, was = ref;
        ellipseArc(ctr, rx, ry, 0, 360).forEach((s, k) => { if (k === 0) move(s[0]); else { curve(s[0], s[1], s[2]); smooth(segs[segs.length - 1]).ell = true; } });
        segs.push(smooth(["Z"])); cur = start = pen = ctr; ref = was; lastSeg = sg;
        continue;
      }
      if (isWord(toks, i, "arc")) {
        i += 3;
        let a0, a1, rx, ry;
        if (toks[i]?.t === "o") {
          const o = Object.fromEntries(splitOptions(toks[i].v).map((x) => { const e = x.indexOf("="); return [x.slice(0, e).trim(), unbrace(x.slice(e + 1))]; }));
          const r = (v, axis) => { const z = evalMath(v); return z.units ? z.v : z.v * Math.hypot(...(axis ? st.y : st.x)); };
          if (o["start angle"] !== undefined) a0 = evalMath(o["start angle"]).v;
          if (o["end angle"] !== undefined) a1 = evalMath(o["end angle"]).v;
          if (o["delta angle"] !== undefined) a1 = a0 + evalMath(o["delta angle"]).v;
          if (o.radius !== undefined) rx = ry = r(o.radius, 0);
          if (o["x radius"] !== undefined) rx = r(o["x radius"], 0);
          if (o["y radius"] !== undefined) ry = r(o["y radius"], 1);
          i++;
        } else if (toks[i]?.t === "c") {
          const parts = toks[i].v.split(":");
          if (parts.length !== 3) fail("an arc the preview can't read: (" + toks[i].v + ")");
          a0 = evalMath(unbrace(parts[0])).v; a1 = evalMath(unbrace(parts[1])).v;
          const rr = parts[2].split(/\s+and\s+/);
          const r = (w, axis) => { const z = evalMath(unbrace(w)); return z.units ? z.v : z.v * Math.hypot(...(axis ? st.y : st.x)); };
          rx = r(rr[0], 0); ry = rr.length === 2 ? r(rr[1], 1) : r(rr[0], 1);
          i++;
        } else fail("arc without its angles and radius");
        if ([a0, a1, rx, ry].some((x) => x === undefined)) fail("an arc without its start, end or radius");
        if (!cur) fail("an arc with nothing before it");
        // (TeX bends it from the point before the closing line: drawn when that is where the path goes on from)
        if (segs[segs.length - 1]?.cycle) fail("an arc right after a cycle");
        // (the angles brought near 0, by whole turns: cos and sin keep their precision)
        { const turn = a0 - (((a0 % 360) + 360) % 360); a0 -= turn; a1 -= turn; }
        const ctr = [cur[0] - rx * Math.cos((a0 * Math.PI) / 180), cur[1] - ry * Math.sin((a0 * Math.PI) / 180)];
        if (curNode) lift();
        const bs = ellipseArc(ctr, rx, ry, a0, a1);
        bs.slice(1).forEach((s, k) => { curve(s[0], s[1], s[2]); if (k < bs.length - 2) smooth(segs[segs.length - 1]); });
        lastSeg = ["A", ctr, rx, ry, a0, a1];
        ref = cur; continue;
      }
      if (isWord(toks, i, "to") || isWord(toks, i, "tonode")) {
        i += 2;
        let out = null, inn = null, bend = null, loose = 1;
        if (toks[i]?.t === "o") {
          for (const o of splitOptions(toks[i].v)) {
            const e = o.indexOf("="), k = (e < 0 ? o : o.slice(0, e)).trim(), v = e < 0 ? null : unbrace(o.slice(e + 1));
            if (k === "out") out = evalMath(v).v;
            else if (k === "in") inn = evalMath(v).v;
            else if (k === "bend left" || k === "bend right") bend = (k === "bend left" ? 1 : -1) * (v === null ? 30 : evalMath(v).v);
            else if (k === "looseness") loose = evalMath(v).v;
            else fail("a to option the preview doesn't draw: " + k);
          }
          i++;
        }
        i = inline(i);
        const q = coordAt(i); if (!q) fail("to without its point");
        const p = q[0], before = lastSeg, first0 = first;
        let end = p;
        if (!cur) fail("to with nothing before it");
        if (out === null && inn === null && bend === null) line(p, q[3]);
        else {
          const dir = (Math.atan2(p[1] - cur[1], p[0] - cur[0]) * 180) / Math.PI, back = dir + 180;
          if (bend !== null) { out = dir + bend; inn = back - bend; }
          if (out === null || inn === null) fail("to with out= but not in= (or in= but not out=)");
          // (from a node, or to one, the curve runs between their borders at the out and in angles, as TikZ's: its
          //  control points from those, and the distance between them)
          const uo = [Math.cos((out * Math.PI) / 180), Math.sin((out * Math.PI) / 180)], ui = [Math.cos((inn * Math.PI) / 180), Math.sin((inn * Math.PI) / 180)];
          if (curNode?.turn || q[3]?.turn) fail("to[bend, out=, in=] at a turned or stretched node isn't drawn by the preview yet");
          // (out= and in= name the border's point by the angle on the page, whatever the path's transform, a bend by the angle
          //  as the transform turns it)
          const atBorder = (nd, at, u) => {
            if (!nd) return at;
            const v = bend === null ? u : [st.m[0] * u[0] + st.m[2] * u[1], st.m[1] * u[0] + st.m[3] * u[1]], l = Math.hypot(v[0], v[1]);
            return l > 1e-12 ? apply(inverse(st.m), this.anchorPt(nd, String((Math.atan2(v[1], v[0]) * 180) / Math.PI))) : at;
          };
          const s0 = atBorder(curNode, cur, uo), s1 = atBorder(q[3], p, ui);
          const dx = s1[0] - s0[0], dy = s1[1] - s0[1], dist = 0.39 * loose * Math.hypot(dx, dy);
          // (a bend's angles are from the line between those points, no longer from the one between the centres)
          const turn = bend !== null && Math.hypot(dx, dy) > 1e-9 ? Math.atan2(dy, dx) - (dir * Math.PI) / 180 : 0, ct = Math.cos(turn), sn = Math.sin(turn);
          const c1 = [s0[0] + dist * (uo[0] * ct - uo[1] * sn), s0[1] + dist * (uo[1] * ct + uo[0] * sn)];
          const c2 = [s1[0] + dist * (ui[0] * ct - ui[1] * sn), s1[1] + dist * (ui[1] * ct + ui[0] * sn)];
          // (a bend starts and ends at those points: what follows it goes on from there. out= and in= are any curve between the
          //  nodes: its ends at the borders toward its control points, what follows it going on from the node)
          if (bend === null) curve(c1, c2, p, q[3]);
          else {
            if (curNode) { curNode.edges.push(this.paths.length); jump(cur = s0); curNode = null; }
            if (q[3]) q[3].edges.push(this.paths.length);
            curve(c1, c2, end = s1);
          }
        }
        placeInline(); lastSeg = before; first = first0; settle(end, q[2]); i = q[1]; continue;
      }
      if (isWord(toks, i, "grid")) {
        i += 4;
        let gst = st;
        if (toks[i]?.t === "o") { gst = this.options(toks[i].v, { ...st }); i++; }
        const q = coordAt(i); if (!q) fail("grid without its corner");
        if (!cur) fail("grid with nothing before it");
        const [sx, sy] = gst.step;
        if (!(sx > 0) || !(sy > 0)) fail("a grid with a step of 0");
        const x0 = Math.min(cur[0], q[0][0]), x1 = Math.max(cur[0], q[0][0]), y0 = Math.min(cur[1], q[0][1]), y1 = Math.max(cur[1], q[0][1]);
        const nx = Math.floor(x1 / sx + 1e-9) - Math.ceil(x0 / sx - 1e-9) + 1, ny = Math.floor(y1 / sy + 1e-9) - Math.ceil(y0 / sy - 1e-9) + 1;
        if (nx + ny > TIKZ_LIMITS.GRID_LINES) fail("a grid of more than " + TIKZ_LIMITS.GRID_LINES + " lines");
        if (curNode) lift();
        const sg = lastSeg, was = ref; move([x0, y0]); move([x1, y1]);
        // (as TikZ: its first line at the first multiple of the step from the near corner, drawn even past the far one;
        //  then each multiple up to the far corner)
        let y = Math.ceil(y0 / sy - 1e-9) * sy; do { move([x0, y]); line([x1, y]); y += sy; } while (y <= y1 + 1e-9);
        let x = Math.ceil(x0 / sx - 1e-9) * sx; do { move([x, y0]); line([x, y1]); x += sx; } while (x <= x1 + 1e-9);
        cur = pen = q[0]; lastSeg = sg; ref = was; settle(q[0], q[2]); i = q[1]; continue;
      }
      if (isWord(toks, i, "node") || isWord(toks, i, "coordinate")) {
        const kind = isWord(toks, i, "node") ? "node" : "coordinate";
        const [spec, j] = this.nodeSpec(toks, i + kind.length, toks.length, kind);
        put(spec, false);
        i = j; continue;
      }
      if (isPlot(toks, i)) { i = plot(i + 4, false); continue; }
      if (isWord(toks, i, "pic") || isWord(toks, i, "edge") || isWord(toks, i, "sin") || isWord(toks, i, "cos") || isWord(toks, i, "parabola")) {
        const w = ["pic", "edge", "sin", "cos", "parabola"].find((x) => isWord(toks, i, x));
        fail("the path operation " + w + " isn't drawn by the preview yet");
      }
      fail("a path the preview can't read at " + JSON.stringify(srcOf(toks.slice(i, i + 4))));
    }
    // (after a grid the path ends in a move to its corner, where TikZ puts the tips)
    if (pen && (st.arrows.end || st.arrows.start) && !segs.some((s) => s[0] === "Z")) segs.push(["M", pen]);
    // (a clipping path is drawn or not, never filled: TikZ stops on fill with clip, "Extra options not allowed")
    if (st.clipPath && st.doFill) fail("a clipping path that is also filled (TikZ allows draw only)");
    // (every path's extent counts toward the picture's box, painted or not (\path reserves its space, as in TeX))
    if (segs.length) this.emit(segs, st);
    else if (st.clipPath) this.addClip("", st);
    // (the path's nodes after it, on top of it, as TikZ draws them)
    for (const draw of later) draw();
    // (a clipping path fixes the box once it and its nodes are in it, until its TeX group ends, as TeX's does)
    if (st.clipPath && st.bb) st.bb.frozen = true;
    this.fixBox(st);
  }
  // (a path used as the bounding box fixes the box once it and its nodes are in it, a path with no segment too, and \node
  //  and \coordinate when every path is: their own option of that name does nothing)
  fixBox(st) {
    if (!st.useAsBox || !st.bb) return;
    // (fixed while still empty: TeX reserves nothing (a 0 x 0 box at the origin) and paints what follows outside it)
    if (!this.box) this.reservedEmpty = true;
    st.bb.frozen = true;
  }

  // (a -| or |- turns at its middle: pos 0.25 is halfway along its first line)
  posPoint(seg, t) {
    if (!seg) return [0, 0];
    return seg[0] !== "LL" ? segPoint(seg, t) : t < 0.5 ? segPoint(seg[1], 2 * t) : segPoint(seg[2], 2 * t - 1);
  }
  border(nd, toward) {
    const dx = toward[0] - nd.c[0], dy = toward[1] - nd.c[1], l = Math.hypot(dx, dy);
    if (!(l > 1e-9)) return nd.c;
    const v = borderDir(nd, [dx / l, dy / l]);
    return [nd.c[0] + v[0], nd.c[1] + v[1]];
  }
  anchorPt(nd, a) { const v = anchorVec(nd, a); return [nd.c[0] + v[0], nd.c[1] + v[1]]; }

  // ---- nodes: [options] (name) at (point) {text}, in any order before the text; a coordinate has no text, or an empty
  // {}, and options after its name are its path's. atOpts: how many options come before the at
  nodeSpec(toks, i, hi, kind) {
    const spec = { opts: [], name: null, at: null, text: null, coordinate: kind === "coordinate", atOpts: 0 };
    while (i < hi) {
      const t = toks[i];
      if (t.t === "o" && !(spec.coordinate && spec.name !== null)) { spec.opts.push(t.v); i++; continue; }
      if (isWord(toks, i, "at") && toks[i + 2]?.t === "c") { spec.at = toks[i + 2].v; spec.atOpts = spec.opts.length; i += 3; continue; }
      if (t.t === "c" && spec.name === null && /^\s*[A-Za-z][\w ]*\s*$/.test(t.v)) { spec.name = t.v.trim(); i++; continue; }
      if (t.t === "g" && kind === "node") { spec.text = t.v; i++; break; }
      if (t.t === "g" && spec.name !== null && !t.v.trim()) i++;
      break;
    }
    if (kind === "node" && spec.text === null) fail("a node without its {text}");
    // (\coordinate (A) at (1,0) {};: the {} an empty group on the path, nothing in TikZ too)
    if (spec.coordinate) while (i < hi && toks[i].t === "g" && !toks[i].v.trim()) i++;
    return [spec, i];
  }
  // where: {at: text of a point}, {canvas: point}, or {path: {spec, cur, seg, mid}, later} (a node on a path)
  // (the styles a node's options define are the node's, not its labels'; an anchor, above and the like too, is its path's or
  //  its scope's until it has its own, and so is the pos of a node between two points, but not their name, label or distance)
  node(spec, st0, where) { return this.styleGroup(() => this.node1(spec, st0, where)); }
  node1(spec, st0, where) {
    if (++this.nodeCount > TIKZ_LIMITS.NODES) fail("more than " + TIKZ_LIMITS.NODES + " nodes in a picture");
    const styles = this.styles, st = { ...st0, arrows: { start: null, end: null }, doDraw: false, doFill: false, labels: [], placeShift: null,
      placeOf: null, pos: where.path?.mid ? st0.pos : null, name: null, m: ID, moves: [] };
    if (spec.coordinate) st.unseen = [];
    this.every("node", st);
    const { unseen } = st; st.unseen = null;
    // (a coordinate is of that shape unless its own options name another)
    if (spec.coordinate) st.shape = "coordinate";
    // (a label: its anchor facing its node, then every label, then its own options)
    if (spec.facing) { st.anchor = spec.facing; this.every("label", st); }
    // (an at after right of=A: the shift is from that point, not from A (pdflatex 3.1.11a, measured))
    [...spec.opts, null].forEach((o, k) => { if (spec.at !== null && k === spec.atOpts) st.placeOf = null; if (o !== null) this.options(o, st); });
    if (spec.facing === "center") st.anchor = "center";   // (whatever its options say)
    // (its options' own transform, turned, stretched and shifted in the order given, about the point it is put at; its
    //  picture's moves that point, and turns or stretches the node only with transform shape. sc: its scale; turn: the
    //  rest, a matrix of area 1 about its centre, or null when it is only scaled)
    // (a pos= with no way before it: the origin, the node turned and stretched with its picture)
    if (st.pos !== null && !where.canvas && !where.path?.seg) st.tshape = true;
    const M = st0.m, own = st.tshape ? mul([M[0], M[1], M[2], M[3], 0, 0], st.m) : st.m;
    st.m = M;
    checkPt([Math.hypot(own[0], own[1]), Math.hypot(own[2], own[3])]);
    const sc = Math.sqrt(Math.abs(own[0] * own[3] - own[1] * own[2]));
    if (!(sc > 1e-6)) fail("a node scaled to nothing");
    const lin = own.slice(0, 4).map((v) => v / sc), turn = lin.every((v, k) => Math.abs(v - ID[k]) < 1e-9) ? null : lin;
    const coord = st.shape === "coordinate";
    if (!coord && unseen?.length) throw unseen[0];
    // the text box: its lines, each typeset by KaTeX at the node's font, stacked a baseline skip apart (TeX's vbox)
    const f = st.fsize, skip = 12 * f * sc;
    // (a label's own node with labels of its own, from every node/.style: each label a node with a label, without end,
    //  as in TeX)
    if (spec.facing && st.labels.length) fail("labels of labels (a label= that every node/.style gives a label's own node too)");
    const lines = coord ? [] : textLines(spec.text ?? "").filter((ln) => ln).map((ln) => {
      const nb = utf8Len(ln);
      if (nb > TIKZ_LIMITS.LABEL_TEXT) fail("a line of a node's text over " + TIKZ_LIMITS.LABEL_TEXT / 1024 + " KiB");
      if ((this.nodeText += nb) > TIKZ_LIMITS.NODE_TEXT) fail("node text past " + TIKZ_LIMITS.NODE_TEXT / 1024 + " KiB in a picture");
      if (!this.opts.label) fail("a node's text needs the preview's renderer");
      const r = this.opts.label(ln, { family: st.family });
      if (nb + (r.more ?? 0) > TIKZ_LIMITS.LABEL_TEXT) fail("a line of a node's text over " + TIKZ_LIMITS.LABEL_TEXT / 1024 + " KiB");
      if ((this.nodeText += r.more ?? 0) > TIKZ_LIMITS.NODE_TEXT) fail("node text past " + TIKZ_LIMITS.NODE_TEXT / 1024 + " KiB in a picture");
      // (its HTML metered as it is made, before it is kept: the total never past LABEL_HTML)
      if ((this.labelHtml += utf8Len(r.html)) > TIKZ_LIMITS.LABEL_HTML) fail("node text past " + TIKZ_LIMITS.LABEL_HTML / 2 ** 20 + " MiB of HTML in a picture");
      if (this.trace) this.trace.labelPeak = Math.max(this.trace.labelPeak || 0, this.labelHtml);
      return { html: r.html, w: r.w * f * designWidth(f) * sc, h: r.h * f * sc, d: r.d * f * sc };
    }).filter((l) => l.html);
    const tw = Math.max(0, ...lines.map((l) => l.w));
    const th = lines.length ? lines[0].h + (lines.length - 1) * skip : 0, td = lines.length ? lines[lines.length - 1].d : 0;
    const isx = st.isx * sc, isy = st.isy * sc, minw = st.minw * sc, minh = st.minh * sc;
    const nd = { shape: coord ? "coordinate" : st.shape, c: null, os: coord ? 0 : (st.osep ?? st.lw / 2) * sc, base: -(th - td) / 2, ex: 4.30554 * sc, edges: [], turn };
    if (nd.shape === "rectangle") { nd.hw = Math.max(tw / 2 + isx, minw / 2); nd.hh = Math.max((th + td) / 2 + isy, minh / 2); }
    else if (nd.shape === "circle") nd.r = Math.max(Math.hypot(tw / 2 + isx, (th + td) / 2 + isy), Math.max(minw, minh) / 2);
    else if (nd.shape === "ellipse") { nd.rx = Math.max((tw / 2 + isx) * Math.SQRT2, minw / 2); nd.ry = Math.max(((th + td) / 2 + isy) * Math.SQRT2, minh / 2); }
    else if (nd.shape === "regular polygon") {
      // (pdflatex 3.1.11a, measured: the polygon circumscribes the circle of radius sqrt 2 times the larger half side of
      //  the text box with its inner sep; its circumradius at least half the larger minimum size. Corner 1 points up
      //  for an odd count of sides, a side lies at the bottom for an even one; regular polygon rotate turns it)
      nd.n = st.polySides ?? 5;
      nd.r = Math.max((Math.SQRT2 * Math.max(tw / 2 + isx, (th + td) / 2 + isy)) / Math.cos(Math.PI / nd.n), Math.max(minw, minh) / 2);
      nd.start = (nd.n % 2 ? 90 : 90 - 180 / nd.n) + (st.polyRot ?? 0);
    }
    // where it goes: a point and the anchor put there; or right=of A (positioning) or right of=A (the old form)
    let p;
    const po = st.placeOf, pn = where.path, other = po ? this.nodes.get(po.name) : null;
    if (po && !other) fail("a node not defined before it is used: (" + po.name + ")");
    // (a place on its path, or a label's on its node, comes before either (pdflatex 3.1.11a, measured))
    if (where.canvas) p = where.canvas;
    else if (st.pos !== null || (pn?.mid && pn.spec.at === null)) p = apply(M, this.posPoint(pn?.seg, st.pos ?? 0.5));
    else if (other) p = po.dir ? this.anchorPt(other, AWAY[po.dir]) : other.c;
    // (a node's at counts its own x and y vectors, a coordinate's its path's)
    else if (!pn || pn.spec.at !== null) p = apply(M, this.pointOf(pn ? pn.spec.at : where.at, spec.coordinate ? st0 : st));
    else if (pn.cur) p = apply(st.m, pn.cur);
    else fail("a node on a path before its first point");
    // (its distances: along the page, or its picture's axes with transform shape)
    const L = st.tshape ? [M[0], M[1], M[2], M[3], 0, 0] : ID, by = (q) => { const w = apply(L, q); p = [p[0] + w[0], p[1] + w[1]]; };
    if (st.placeShift) by(st.placeShift);
    // (then its transform options in order, from that point)
    const F = st.moves.reduce((m, f) => mul(m, f({ ...st, m })), [L[0], L[1], L[2], L[3], p[0], p[1]]);
    const av = anchorVec(nd, st.anchor || "center");
    nd.c = checkPt([F[4] - av[0], F[5] - av[1]]);
    // (its extent too, not only its centre: a minimum width or a scale can make a node of any size)
    const bb = borderBox(nd, this.box); checkPt([bb[0], bb[1]]); checkPt([bb[2], bb[3]]);
    const name = spec.name || st.name;
    if (name) { this.nodes.set(name, nd); this.named.set(name, nd.c); }
    // (a node on a path is placed where the path has it, so that the path can go on to it, and drawn after the path, its
    //  labels with the styles of its place)
    const draw = () => this.styleGroup(() => {
      if (!coord) this.drawNode(nd, st, name, lines, tw, th, td, f * sc);
      this.styles = styles; this.ownStyles = false; this.drawLabels(nd, st, st0);
    });
    if (where.later) where.later.push(draw); else draw();
    return nd;
  }
  drawNode(nd, st, name, lines, tw, th, td, size) {
    // its shape: drawn or filled as a path of its own (the box then padded as a path's), or its border only in the box
    const [cx, cy] = nd.c, m = matrixOf(nd);
    if (st.doDraw || st.doFill) {
      // (turned first, then its corners rounded: TeX rounds by the same length whatever the node's stretch)
      const segs = outline(nd, st.rounded).map((sg) => Object.assign([sg[0], ...sg.slice(1).map((q) => apply(m, q))], { ell: sg.ell, smooth: sg.smooth }));
      this.count(segs.length);
      this.emit(segs, { ...st, m: ID, clipPath: false });
    } else if (!st.bb?.frozen) this.addBox(borderBox(nd, this.box));
    // its text: each line's left and baseline, in the canvas
    const top = cy + (th + td) / 2, left = cx - tw / 2;
    let y = top - (lines[0]?.h ?? 0);
    for (const l of lines) {
      l.x = left + (st.align === "left" ? 0 : st.align === "right" ? tw - l.w : (tw - l.w) / 2); l.base = y; y -= 12 * size;
      checkPt([l.x, l.base]); checkPt([l.x + l.w, l.base + l.h]);
    }
    // (the text box's corners as drawn, turned with the node)
    const tc = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map((q) => checkPt(apply(m, [(q[0] * tw) / 2, (q[1] * (th + td)) / 2])));
    // (its text is HTML over the SVG, not clipped by it: drawn only when it lies inside every clip, all rectangles on the
    //  axes; text a clip would cut is named)
    const clip = st.cf?.clip;
    if (clip && lines.length && !(clip.rect && tc.every((q) => q[0] >= clip.rect[0] - 0.01 && q[1] >= clip.rect[1] - 0.01 && q[0] <= clip.rect[2] + 0.01 && q[1] <= clip.rect[3] + 0.01)))
      fail("a node's text across a clip isn't drawn by the preview yet");
    this.nodeList.push({ nd, name, lines, color: st.text ?? st.color, op: st.top ?? st.fop, size });
  }
  drawLabels(nd, st, st0) {
    // its labels: label=[options]where:text, a node of its own at this node's border, its anchor facing this one, as
    //  see-through as this one is
    const coord = nd.shape === "coordinate";
    for (const lab of st.labels) {
      let t = lab.trim();
      const lo = [];
      if (t.startsWith("[")) { const k = t.indexOf("]"); if (k < 0) fail("a label the preview can't read: " + lab); lo.push(t.slice(1, k)); t = t.slice(k + 1); }
      // (where: up to the first colon outside braces; none, or an empty one: above)
      let k = 0, deep = 0;
      for (; k < t.length && (deep || t[k] !== ":"); k++) { if (t[k] === "\\") k++; else if (t[k] === "{") deep++; else if (t[k] === "}") deep--; }
      const dir = (k < t.length && unbrace(t.slice(0, k).trim()).trim().replace(/\s+/g, " ")) || "above", text = k < t.length ? t.slice(k + 1) : t;
      // (a direction is its angle, above left 135, not the corner, an expression's cut to a whole number of degrees; an
      //  anchor's name is that anchor. The label's anchor faces back along it as the node turns it (a coordinate
      //  doesn't): a side's near an axis, else a corner's; its own options after it, so an anchor or a
      //  side of its own holds (pdflatex 3.1.11a, measured))
      let facing = "center", pt = nd.c;
      if (dir !== "center") {
        let u, at = NaN;
        if (!coord && (Object.hasOwn(COMPASS, dir) || /^(base|mid)( west| east)?$/.test(dir))) { u = anchorVec(nd, dir); pt = [nd.c[0] + u[0], nd.c[1] + u[1]]; }
        else {
          if (Object.hasOwn(PLACES, dir)) at = (Math.atan2(PLACES[dir][1], PLACES[dir][0]) * 180) / Math.PI;
          else try { at = Math.trunc(+evalMath(dir).v.toFixed(5)); } catch { at = NaN; }
          const r = (at * Math.PI) / 180, w = [Math.cos(r), Math.sin(r)];
          u = coord ? w : turned(nd, w); if (Number.isFinite(at)) pt = this.anchorPt(nd, String(at));
        }
        if (!(Math.hypot(u[0], u[1]) > 1e-9)) fail("a label's position the preview can't read: " + dir.slice(0, 40));
        // (0.05 of a unit across the axis is a side's still, 0.06 on a coordinate: 3 degrees is a corner's on a node,
        //  a side's there)
        const l = Math.hypot(u[0], u[1]) * (coord ? 0.06 : 0.05), sx = Math.abs(u[0]) < l ? 0 : Math.sign(u[0]), sy = Math.abs(u[1]) < l ? 0 : Math.sign(u[1]);
        // (a coordinate's angle more than a turn below 0 or two above it: to its right, pdflatex 3.1.11a, measured)
        facing = coord && (at < -360 || at > 720) ? "west" : OPPOSITE[[["below left", "left", "above left"], ["below", "", "above"], ["below right", "right", "above right"]][sx + 1][sy + 1]];
      }
      this.node({ opts: lo, facing, name: null, at: null, text: unbrace(text) }, { ...st0, labels: [] }, { canvas: pt });
    }
  }
  place(st, dir, val) {
    st.anchor = OPPOSITE[dir];
    if (val === null) return;
    // (the last distance counts, from the last node named)
    const m = /^(?:(.*?)\s+)?of\s+(.+)$/s.exec(val);
    if (m) st.placeOf = { name: nodeName(m[2]), dir };
    if (m || this.positioning) { const d = m ? m[1] : val; st.placeShift = away(d ? lengths(d) : st.ndist, dir, st); return; }
    // (without the positioning library above=1cm is only a shift, a scope's or a path's too, and a number is pt)
    const d = evalMath(val).v, [ux, uy] = PLACES[dir];
    this.turnBy(st, () => [1, 0, 0, 1, ux * d, uy * d]);
  }

  // ---- one path into SVG, its points mapped to the canvas
  emit(segs, st) {
    const m = st.m;
    // (this path's own extent, padded by half its line width and its arrow tips, then merged into the picture's)
    let bx = null;
    const P = (p) => { checkPt(p = apply(m, p)); bx = bx ? [Math.min(bx[0], p[0]), Math.min(bx[1], p[1]), Math.max(bx[2], p[0]), Math.max(bx[3], p[1])] : [p[0], p[1], p[0], p[1]]; return p; };
    const dOf = (ss) => ss.map((s) => s[0] + s.slice(1).map((p) => xy(checkPt(p))).join(" ")).join("");
    // (rounded on the page, whatever the picture's scale; the box is the path's before its corners are rounded: as pgf's.
    //  In a circle or an ellipse, not an arc, TeX's box leaves out a curve's first control point when its x is within the
    //  picture's box so far, or, when the path is drawn, its own; every other curve's points all count (pdflatex 3.1.11a,
    //  measured))
    const page = segs.map((s) => Object.assign([s[0], ...s.slice(1).map((p, k) => { const c = checkPt(apply(m, p)); return s.ell && k === 0 && within(c[0], bx, st.doDraw ? null : this.box) ? c : P(p); })], { smooth: s.smooth }));
    const pad = st.doDraw ? st.lw / 2 : 0;
    bx = [bx[0] - pad, bx[1] - pad, bx[2] + pad, bx[3] + pad];
    // (tips only on an open path that isn't a clip's, at its last part's two ends. One where its first or last segment has no
    //  length, or that is only a move, points up the page: pgf's)
    const way = st.rounded ? roundCorners(page, st.rounded) : page, last = Math.max(0, way.findLastIndex((s) => s[0] === "M")), tail = way.slice(last), tips = [], ends = way.slice(), marks = [];
    if (st.doDraw && !st.clipPath && !segs.some((s) => s[0] === "Z")) for (const start of [false, true]) {
      const name = start ? st.arrows.start : st.arrows.end, [tip, meta, n, rev] = this.tipOf(name, st);
      if (!tip) continue;
      const E = start ? tail[0][1] : tail.at(-1).at(-1), b = shaft(tip, meta, rev, st.lw), k = start ? last : way.length - 1;
      // (the line stops inside its tip: its end is moved back along its direction there, a curve's other points staying,
      //  however short it is; without one it is moved up, out of the tip. The end's tip first, so the start's direction is
      //  the shortened path's, turned round where that went past the start; as pdflatex's)
      const way1 = tail.length > 1 ? tangent(ends.slice(last), start) : null, reach = Math.max(TIP_LINE, b), dir = way1 || [0, 1];
      const put = (j, q) => { ends[j] = Object.assign(q, { smooth: ends[j].smooth, ell: ends[j].ell }); }, back = (by) => [E[0] - dir[0] * by, E[1] - dir[1] * by];
      if (tail.length > 1) put(k, [...ends[k].slice(0, -1), back(way1 ? b : -b)]);
      // (a curve whose first control point is its start: the next one that isn't in its place, as pdflatex's when it has a tip there)
      if (start && tail[1]?.[0] === "C" && same(tail[1][1], E)) { const c = ends[k + 1]; put(k + 1, ["C", same(c[2], E) ? c[3] : c[2], ...c.slice(2)]); }
      tips.push({ name, start, dir: way1, b, reach });
      marks[start ? "unshift" : "push"](...(start ? [["M", E], ["L", back(reach)]] : [["M", back(reach)], ["L", E]]));
      if (!meta) continue;
      const [ux, uy] = dir, len = tipGap(tip, meta, st.lw), h = tipHalf(tip, st.lw) + st.lw / 2;
      // (its box: across at its back, or for a tip of lines a line width before that, and at a doubled one's
      //  end; a turned one's is at its front, and its point's, as wide as the line for a tip of lines)
      const w = isLine(tip) ? st.lw : 0;
      for (const [back, k] of (rev ? [0, (n - 1) * len + w] : [n * len, len - w]).flatMap((v) => [[v, h], [v, -h]]).concat(rev ? [[n * len, w / 2], [n * len, -w / 2]] : [])) { const x = E[0] - ux * back + uy * k, y = E[1] - uy * back - ux * k; bx = [Math.min(bx[0], x), Math.min(bx[1], y), Math.max(bx[2], x), Math.max(bx[3], y)]; }
    }
    // (on: the tips are the painted path's own, each forward of its shortened end; else an unpainted line's at each, where
    //  that end isn't a line that goes the tip's way and is long enough, for the tip's size, to turn it right when its points
    //  are rounded)
    const on = last === 0 && tips.every(({ start, dir, reach }) => {
      const s = ends.at(start ? 1 : -1);
      if (!dir || s?.[0] !== "L") return false;
      const [p, q] = start ? [s[1], ends[0][1]] : [ends.at(-2).at(-1), s[1]];
      return (q[0] - p[0]) * dir[0] + (q[1] - p[1]) * dir[1] >= reach;
    });
    const d = dOf(ends);
    // (a fixed box takes nothing more; the path is painted only if drawn or filled)
    if (!st.bb?.frozen) this.addBox(bx);
    if (st.doDraw || st.doFill) this.paths.push({ d, st, clip: st.cf?.clip, tips, on, tail: !tips.length || on ? d : dOf(marks) });
    if (st.clipPath) this.addClip(dOf(way), st);
  }
  // a clipping path: what follows it in its pgf scope is painted inside it and inside the clips before it (an SVG clipPath,
  // clipped by the outer one). rect: the clip's region when it and every clip around it are rectangles on the axes (an
  // empty path clips everything: an empty region), what a node's text, HTML over the SVG, is checked against
  addClip(d, st) {
    if (!st.cf) return;
    const parent = st.cf.clip, r = d ? axisRect(d) : [0, 0, -1, -1];
    const rect = r && (!parent || parent.rect) ? (parent ? [Math.max(r[0], parent.rect[0]), Math.max(r[1], parent.rect[1]), Math.min(r[2], parent.rect[2]), Math.min(r[3], parent.rect[3])] : r) : null;
    st.cf.clip = { id: "tk" + ++this.R.idn, d, parent, rect };
    this.clips.push(st.cf.clip);
  }
  // an arrow spec's tips, kept by name until the path is drawn (the default tip, >=, is the path's last one, Codex on
  //  #18630): its {start, end}, each a name or "" (r before one of > at the start or < at the end: turned round)
  arrows(a) { return { start: a.start.replace(/^>/, "r>") || null, end: a.end.replace(/^</, "r<") || null }; }
  // a tip's name at draw time: [the shape painted, whether it is arrows.meta's (those widen the box), how many of it, whether
  //  it is turned round]. > and < are the default tip (>=, "to" unless set); >> and <<, >>> and <<< it doubled and tripled
  tipOf(name, st) {
    if (!name) return [];
    // (st.defaultName: the >= option's tip, unset for TikZ's own default, arrows.meta's > when that library is loaded, as
    //  the document or a package may; so for |)
    const def = st.defaultName, m = /^(r?)([<>]+)$/.exec(name), meta = this.meta;
    if (!m) { const t = plainTip(name), tip = TIPS[t]; return [tip, !LEGACY_TIPS.has(t) && (meta || t !== "|" && t !== "To"), 1, t !== name && !(tip === "bar" && meta)]; }
    const [tip, wide, n, turned] = !def || def === ">" || def === "<" ? ["to", meta, 1] : this.tipOf(def, { ...st, defaultName: null });
    return [tip, wide, m[2].length > 1 ? m[2].length : n, !!m[1] !== !!turned && !(tip === "bar" && wide)];
  }
  // (a filled tip is as see-through as a filling, its rim, arrows.meta's, as the line; the others as the line)
  marker(name, color, st, by) {
    const [tip, meta, n, rev] = this.tipOf(name, st), { lw, dop, fop } = st;
    const line = isLine(tip), key = [tip, color, fmtNum(lw), n, tipGap(tip, meta, lw), line ? dop : fop, !line && dop !== fop ? dop : "", rev ? 1 : "", meta ? "" : "0", by ? fmtNum(by) : 0].join("|");
    if (!this.markers.has(key)) this.markers.set(key, "tk" + ++this.R.idn);
    return "url(#" + this.markers.get(key) + ')"';
  }

  // the picture's baseline, a y in TeX's coordinates, pt: a dimension (a bare number is pt), or a point's y: the current
  // bounding box's centre or a compass anchor of it, a node's anchor or any coordinate, after an xshift/yshift as TikZ's
  // ([yshift=-1ex]current bounding box.center)). TikZ reads it in the canvas, outside the picture's own transform and
  // x/y vectors (scale, rotate, shift, x=, y=), so the point is read in a fresh state
  baselineY(spec) {
    const st = this.base();
    const t = unbrace(spec);
    if (!t.startsWith("(")) return evalMath(t).v;
    if (!t.endsWith(")")) fail("a baseline the preview can't read: " + t);
    let inner = t.slice(1, -1).trim(), d = [0, 0];
    const o = /^\[([^\]]*)\]\s*/.exec(inner);
    if (o) {
      for (const kv of splitOptions(o[1])) {
        const m = /^\s*([xy])shift\s*=\s*(.+?)\s*$/s.exec(kv);
        if (!m) fail("a baseline option the preview doesn't draw: " + kv.trim());
        d[m[1] === "x" ? 0 : 1] += evalMath(unbrace(m[2])).v;
      }
      inner = inner.slice(o[0].length);
    }
    const dy = d[1], cb = /^current bounding box(?:\.(.+))?$/.exec(inner);
    if (!cb) return this.pointOf(inner, st)[1] + dy;
    const [, y0, , y1] = this.box, a = (cb[1] ?? "center").trim();
    const y = ["north", "north east", "north west"].includes(a) ? y1 : ["south", "south east", "south west"].includes(a) ? y0 : ["center", "east", "west"].includes(a) ? (y0 + y1) / 2 : null;
    if (y === null) fail("an anchor of the current bounding box the preview doesn't draw: " + a);
    return y + dy;
  }
  svg(st) {
    if (!this.box && !this.reservedEmpty) return null;
    if (!this.box) this.box = [0, 0, 0, 0];
    // (each path's own pad, half its line width and its tips, already in the box as it was drawn: the box again, padded)
    const [x0, y0, x1, y1] = this.box;
    const W = Math.max(1, x1 - x0), H = Math.max(1, y1 - y0);
    const X = (x) => fmtNum(x - x0), Y = (y) => fmtNum(y1 - y);
    let body = "", defs = "";
    for (const p of this.paths) {
      const st = p.st;
      const stroke = st.doDraw ? st.draw ?? st.color : "none", fill = st.doFill ? st.fill ?? st.color : "none";
      const at = (t) => t.replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_, a, b) => X(+a) + "," + Y(+b)), d = at(p.d);
      let a = '<path d="' + d + '" fill="' + fill + '" stroke="' + stroke + '"' + (p.clip ? ' clip-path="url(#' + p.clip.id + ')"' : "");
      if (st.doDraw) {
        a += ' stroke-width="' + fmtNum(st.lw) + '"';
        if (st.dash) a += ' stroke-dasharray="' + st.dash.map((v) => fmtNum(v === "lw" ? Math.max(st.lw, 0.01) : v)).join(" ") + '"';
        if (st.cap) a += ' stroke-linecap="' + st.cap + '"';
        if (st.join) a += ' stroke-linejoin="' + st.join + '"';
      }
      const { dop, fop } = st;
      if (dop < 1 && st.doDraw) a += ' stroke-opacity="' + fmtNum(dop) + '"';
      if (fop < 1 && st.doFill) a += ' fill-opacity="' + fmtNum(fop) + '"';
      // (its tips: its own, or those of a path beside it, unpainted)
      const on = p.tips.map(({ name, start, b }) => (start ? " marker-start" : " marker-end") + '="' + this.marker(name, stroke, st, p.on ? b : 0)).join("");
      body += a + (on && !p.on ? '/><path d="' + at(p.tail) + '" fill="none" stroke="none"' + (p.clip ? ' clip-path="url(#' + p.clip.id + ')"' : "") : "") + on + "/>";
    }
    // (each clip, inside the one before it in its scope: an SVG clipPath, its own clip-path the outer one)
    for (const c of this.clips) defs += '<clipPath id="' + c.id + '"' + (c.parent ? ' clip-path="url(#' + c.parent.id + ')"' : "") + '><path d="' + c.d.replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_, a, b) => X(+a) + "," + Y(+b)) + '"/></clipPath>';
    for (const [key, id] of this.markers) {
      defs += markerSvg(id, ...key.split("|"));
    }
    // (each node: a span holding its data, the centre, its border's box and the paths that end at it, in TeX's
    //  coordinates, pt, and its text, each line where TeX puts it: its left and the top of its box, KaTeX's HTML at the
    //  node's size, set on KaTeX's own element (so no stylesheet's .katex size applies), centred in the width the
    //  metrics give, overflowing both sides if a browser draws it wider. line-height 0: the line's box is KaTeX's struts,
    //  the text box itself)
    let texts = "";
    for (const n of this.nodeList) {
      const nd = n.nd, bb = borderBox(nd);
      texts += '<span class="tikz-n" data-name="' + (n.name || "") + '" data-c="' + nd.c.map(fmtNum).join(" ") + '" data-box="' + bb.map(fmtNum).join(" ") +
        '" data-edges="' + nd.edges.join(" ") + '" style="position:absolute;left:0;top:0;color:' + n.color + (n.op < 1 ? ";opacity:" + fmtNum(n.op) : "") + '">';
      for (const l of n.lines) {
        texts += '<span style="position:absolute;left:' + X(l.x) + "pt;top:" + Y(l.base + l.h) + "pt;width:" + fmtNum(l.w) + "pt;display:flex;justify-content:center;line-height:0;white-space:nowrap" + (nd.turn ? ";transform-origin:" + fmtNum(nd.c[0] - l.x) + "pt " + fmtNum(l.base + l.h - nd.c[1]) + "pt;transform:matrix(" + [nd.turn[0], -nd.turn[1], -nd.turn[2], nd.turn[3]].map((v) => Math.round(v * 1e6) / 1e6 || 0).join(",") + ",0,0)" : "") + '">' +
          l.html.replace('<span class="katex">', '<span class="katex" style="line-height:0;font-size:' + fmtNum(10 * n.size) + 'pt">') + "</span>";
      }
      texts += "</span>";
    }
    // (its own inline styles, no stylesheet: the picture's box as TeX's, on the baseline; strokes past it shown. data-box:
    //  that box in TeX's coordinates, pt, x0 y0 x1 y1, for the tests and a later on-page correction)
    // (with a baseline option, its y on the text's baseline: the picture's bottom that far below it, as TeX's box)
    // (the span's bottom is y1 - H, below y0 when the picture is under 1pt tall)
    const base = st?.baseline == null ? null : checkPt([0, this.baselineY(st.baseline)])[1];
    const head = '<span class="tikz" data-box="' + [x0, y0, x1, y1].map(fmtNum).join(" ") + '" style="display:inline-block;position:relative;vertical-align:' + (base === null ? "baseline" : fmtNum(y1 - H - base || 0) + "pt") + ';width:' + fmtNum(W) + "pt;height:" + fmtNum(H) + 'pt"><svg width="' + fmtNum(W) + 'pt" height="' + fmtNum(H) + 'pt" viewBox="0 0 ' + fmtNum(W) + " " + fmtNum(H) + '" style="display:block;overflow:visible">' +
      "";
    // (the picture's size, UTF-8 bytes, from its parts before they are joined)
    const size = utf8Len(head) + (defs ? 13 + utf8Len(defs) : 0) + utf8Len(body) + 6 + utf8Len(texts) + 7;
    if (size > TIKZ_LIMITS.SVG_BYTES) fail("a picture over " + TIKZ_LIMITS.SVG_BYTES / 2 ** 20 + " MiB of rendered output");
    const out = head + (defs ? "<defs>" + defs + "</defs>" : "") + body + "</svg>" + texts + "</span>";
    return out;
  }
}

// ------------------------------------------------------------------ nodes' helpers
const INNER_SEP = 3.333;    // 0.3333em of TeX's 10pt
const SHAPES = new Set(["rectangle", "circle", "ellipse", "coordinate", "regular polygon"]);
// (above=..., right=of A: the direction, the anchor put at the point, and, for "of", the other node's anchor it starts from)
const PLACES = { above: [0, 1], below: [0, -1], left: [-1, 0], right: [1, 0], "above left": [-1, 1], "above right": [1, 1], "below left": [-1, -1], "below right": [1, -1] };
const OPPOSITE = { above: "south", below: "north", left: "east", right: "west", "above left": "south east", "above right": "south west", "below left": "north east", "below right": "north west" };
// (options that only show on a node's shape or its text)
const UNSEEN = /^(shape|text (width|height|depth)|diamond|trapezium|star|semicircle|kite|dart|cloud|signal|tape|cylinder|isosceles triangle|circular sector|(rounded|chamfered|cross out|strike out|forbidden|magnetic|single|double|circle|ellipse|rectangle) ?[a-z ]*|shade|(top|bottom|left|right|middle|inner|outer|ball) color|shading|pattern|double|drop shadow|circular drop shadow|blur shadow)\s*(=|$)/;
const AWAY = { above: "north", below: "south", left: "west", right: "east", "above left": "north west", "above right": "north east", "below left": "south west", "below right": "south east" };
// distances: "1cm", or "1cm and 2cm", the vertical one first
const lengths = (text) => text.split(/\s+and\s+/).map(evalMath);
// how far that is towards dir, [x, y] (positioning): the two distances, a number along the x or the y vector, added up, and
// the sum's part on each side of dir; one distance alone measured along a diagonal
function away(d, dir, st) {
  const [x, y] = PLACES[dir], [v, h = v] = d, k = x && y && !d[1] ? Math.SQRT1_2 : 1, X = h.units ? [h.v, 0] : st.x.map((c) => c * h.v), Y = v.units ? [0, v.v] : st.y.map((c) => c * v.v);
  return [x * k * (X[0] + Y[0]), y * k * (X[1] + Y[1])];
}
const POSITIONS = { midway: 0.5, "near start": 0.25, "near end": 0.75, "very near start": 0.125, "very near end": 0.875, "at start": 0, "at end": 1 };
const COMPASS = { center: [0, 0], north: [0, 1], south: [0, -1], east: [1, 0], west: [-1, 0], "north east": [1, 1], "north west": [-1, 1], "south east": [1, -1], "south west": [-1, -1] };
const FONT_SIZES = { tiny: 0.5, scriptsize: 0.7, footnotesize: 0.8, small: 0.9, normalsize: 1, large: 1.2, Large: 1.44, LARGE: 1.728, huge: 2.074, Huge: 2.488 };
const FONT_FAMILIES = { bfseries: "bold", bf: "bold", itshape: "italic", it: "italic", em: "italic", sffamily: "sans", sf: "sans", ttfamily: "mono", tt: "mono", rmfamily: null, rm: null, normalfont: null, upshape: null, mdseries: null };
function fontOf(v) {
  const out = {};
  const rest = v.replace(/\\([A-Za-z]+)/g, (_, n) => {
    if (Object.hasOwn(FONT_SIZES, n)) out.fsize = FONT_SIZES[n];
    else if (Object.hasOwn(FONT_FAMILIES, n)) out.family = FONT_FAMILIES[n];
    else fail("a font the preview doesn't set: \\" + n);
    return "";
  });
  if (rest.trim()) fail("a font the preview doesn't set: " + rest.trim().slice(0, 40));
  return out;
}
function nodeName(v) { const t = unbrace(v).replace(/^\((.*)\)$/s, "$1").trim(); if (!/^[A-Za-z][\w ]*$/.test(t)) fail("a node name the preview can't use: " + t.slice(0, 40)); return t; }
function anchorName(v) {
  const t = v.trim();
  if (Object.hasOwn(COMPASS, t) || /^(base|mid)( west| east)?$/.test(t) || /^-?\d+(\.\d+)?$/.test(t)) return t;
  fail("an anchor the preview doesn't know: " + t.slice(0, 40));
}
// (a node's text as its lines: split at \\ outside braces and math; each trimmed, as TeX's box does)
function textLines(t) {
  const out = []; let d = 0, math = false, cur = "";
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === "\\" && t[i + 1] === "\\" && d === 0 && !math) { out.push(cur); cur = ""; i++; if (t[i + 1] === "[") { const k = t.indexOf("]", i); if (k > 0) i = k; } continue; }
    if (c === "\\") { cur += c + (t[i + 1] ?? ""); i++; continue; }
    if (c === "{") d++; else if (c === "}") d--; else if (c === "$") math = !math;
    cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}
function segPoint(sg, t) {
  if (sg[0] === "A") { const [, c, rx, ry, a0, a1] = sg, a = ((a0 + t * (a1 - a0)) * Math.PI) / 180; return [c[0] + rx * Math.cos(a), c[1] + ry * Math.sin(a)]; }
  if (sg[0] === "L" || sg[0] === "D") return [sg[1][0] + t * (sg[2][0] - sg[1][0]), sg[1][1] + t * (sg[2][1] - sg[1][1])];
  const [, p0, c1, c2, p3] = sg, u = 1 - t;
  return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * p3[k]);
}
// (a node's anchor, from its centre: on its border plus its outer sep; base and mid on its text's baseline and half an ex up)
function anchorVec(nd, a) { return turned(nd, ownAnchor(nd, a)); }
function ownAnchor(nd, a) {
  if (nd.shape === "coordinate" || a === "center") return [0, 0];
  const bm = /^(base|mid)( west| east)?$/.exec(a);
  if (bm) { const y = nd.base + (bm[1] === "mid" ? nd.ex / 2 : 0); return [bm[2] ? (bm[2] === " west" ? -1 : 1) * ownBorder(nd, [1, 0])[0] : 0, y]; }
  if (Object.hasOwn(COMPASS, a)) {
    const [ux, uy] = COMPASS[a];
    if (nd.shape === "rectangle") return [ux * (nd.hw + nd.os), uy * (nd.hh + nd.os)];
    if (nd.shape === "regular polygon") return ownBorder(nd, [ux / Math.hypot(ux, uy), uy / Math.hypot(ux, uy)]);
    const t = Math.atan2(uy, ux), rx = (nd.shape === "circle" ? nd.r : nd.rx) + nd.os, ry = (nd.shape === "circle" ? nd.r : nd.ry) + nd.os;
    return [rx * Math.cos(t), ry * Math.sin(t)];
  }
  const t = (Number(a) * Math.PI) / 180;
  return ownBorder(nd, [Math.cos(t), Math.sin(t)]);
}
// (the point of the border plus outer sep in the direction u, a unit vector, from the centre)
function borderDir(nd, u) {
  if (!nd.turn) return ownBorder(nd, u);
  const v = apply(inverse([...nd.turn, 0, 0]), u), l = Math.hypot(v[0], v[1]);
  return turned(nd, ownBorder(nd, [v[0] / l, v[1] / l]));
}
// (a turned or stretched node: a vector from its centre in its own axes, as it lies in the picture; its whole matrix)
const turned = (nd, v) => (nd.turn ? apply([...nd.turn, 0, 0], v) : v);
const matrixOf = (nd) => [...(nd.turn ?? [1, 0, 0, 1]), nd.c[0], nd.c[1]];
function ownBorder(nd, u) {
  if (nd.shape === "coordinate") return [0, 0];
  if (nd.shape === "rectangle") {
    const W = nd.hw + nd.os, H = nd.hh + nd.os;
    const k = Math.min(Math.abs(u[0]) > 1e-12 ? W / Math.abs(u[0]) : Infinity, Math.abs(u[1]) > 1e-12 ? H / Math.abs(u[1]) : Infinity);
    return [u[0] * k, u[1] * k];
  }
  if (nd.shape === "regular polygon") {
    // (the polygon pushed out by the outer sep, its corners at R = r + os / cos(pi / n): the side between the two corners
    //  either side of u's angle, found from the angle alone, so a lookup costs the same for any count of sides)
    const R = nd.r + nd.os / Math.cos(Math.PI / nd.n), step = 360 / nd.n, deg = Math.PI / 180;
    const j = Math.floor(((((Math.atan2(u[1], u[0]) / deg - nd.start) % 360) + 360) % 360) / step);
    const a = (nd.start + j * step) * deg, b = a + step * deg, p = [R * Math.cos(a), R * Math.sin(a)];
    const ex = R * Math.cos(b) - p[0], ey = R * Math.sin(b) - p[1], den = u[0] * ey - u[1] * ex;
    const k = Math.abs(den) > 1e-12 ? (p[0] * ey - p[1] * ex) / den : 0;
    return [u[0] * k, u[1] * k];
  }
  const rx = (nd.shape === "circle" ? nd.r : nd.rx) + nd.os, ry = (nd.shape === "circle" ? nd.r : nd.ry) + nd.os;
  const k = 1 / Math.hypot(u[0] / rx, u[1] / ry);
  return [u[0] * k, u[1] * k];
}
// (a regular polygon's corners at circumradius R, from its centre, corner 1 first, counter-clockwise)
function polyCorners(nd, R) {
  return Array.from({ length: nd.n }, (_, j) => { const a = ((nd.start + (360 * j) / nd.n) * Math.PI) / 180; return [R * Math.cos(a), R * Math.sin(a)]; });
}
// (its border's box, without the outer sep: what TeX's bounding box takes from a node not drawn)
function borderBox(nd, pic = null) {
  if (nd.shape === "coordinate") return [...nd.c, ...nd.c];
  if (nd.turn) {
    // (as emit takes them: an ellipse's first control points only when past the picture's box so far)
    const m = matrixOf(nd); let b = null;
    for (const sg of outline(nd)) sg.slice(1).forEach((q, k) => {
      const [x, y] = apply(m, q);
      if (!(sg[0] === "C" && k === 0 && within(x, b, pic))) b = b ? [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)] : [x, y, x, y];
    });
    return b;
  }
  if (nd.shape === "regular polygon") { const P = polyCorners(nd, nd.r), xs = P.map((q) => nd.c[0] + q[0]), ys = P.map((q) => nd.c[1] + q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; }
  const [cx, cy] = nd.c, w = nd.shape === "rectangle" ? nd.hw : nd.shape === "circle" ? nd.r : nd.rx, h = nd.shape === "rectangle" ? nd.hh : nd.shape === "circle" ? nd.r : nd.ry;
  return [cx - w, cy - h, cx + w, cy + h];
}

// (is x inside a path's box and its picture's before it, taken as one?)
const within = (x, b, pic) => x >= Math.min(b[0], pic?.[0] ?? Infinity) && x <= Math.max(b[2], pic?.[2] ?? -Infinity);

// (its border as a path about its centre, in its own axes. A rounded rectangle from its top right corner, to the left, so
//  that a dash pattern starts where TikZ's does; a sharp one from its bottom left, to the right; a polygon from corner 1)
function outline(nd, rounded) {
  if (nd.shape === "coordinate") return [["M", [0, 0]]];
  const { hw, hh } = nd, ring = (l) => l.map((q, k) => [k ? "L" : "M", q]).concat([["Z"]]);
  if (nd.shape === "rectangle") return ring(rounded ? [[hw, hh], [-hw, hh], [-hw, -hh], [hw, -hh]] : [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]);
  if (nd.shape === "regular polygon") return ring(polyCorners(nd, nd.r));
  return ellipseArc([0, 0], nd.shape === "circle" ? nd.r : nd.rx, nd.shape === "circle" ? nd.r : nd.ry, 0, 360).map((sg, k) => (k === 0 ? ["M", sg[0]] : Object.assign(["C", sg[0], sg[1], sg[2]], { ell: true }))).concat([["Z"]]).map(smooth);
}

// ------------------------------------------------------------------ helpers
// an arrow tip's half width in its box (across the line), in pt, for a line width (pdflatex, TikZ 3.1: at 0.4 pt and 1.6 pt;
// linear in the line width between)
const tipHalf = (tip, lw) => { const [a, b] = { to: [1.677, 1.806], tri: [1.35, 1.3], bar: [1.5, 1.5] }[tip] ?? [1.125, 1.1875]; return a + b * lw; };
// a tip's length in its box, and how far behind a doubled one's head the second is, in pt: measured (pdflatex, TikZ
// 3.1.11a, at 0.2 to 3 pt), exactly linear in the line width; arrows.meta's tips, then the legacy ones
const tipGap = (tip, meta, lw) => { const [a, b] = tip === "bar" ? [0, 1] : (meta ? { to: [1.6, 2.2], tri: [2.338, 3.118] }[tip] ?? [3, 4.5] : { to: [1.05, 1.925], stealth: [2.24, 2.4], latex: [2.8, 3] }[tip]); return a + b * lw; };
// an arrows.meta tip's outline: the line's width up to about 2 pt (a latex's 6), then thinner, as pdflatex's (0.1 to 20 pt)
const RIM = { stealth: [0.5063, 0.7594], latex: [0.6, 0.9], tri: [0.5847, 0.7794] };
const tipRim = (tip, meta, lw) => (meta && RIM[tip] ? Math.min(lw, RIM[tip][0] + RIM[tip][1] * lw) : 0);
// where the line ends before a tip's point, and before a turned one's, a + b·lw + c·its outline: measured the same way,
// arrows.meta's, then the legacy ones
const SHAFT = { stealth: [2.025, 3.0375, -0.4117, 3, 4.5, -1.674], latex: [3, 4.5, -0.5, 3, 4, -2.0615], tri: [2.338, 3.118, -0.25, 2.338, 3.118, -1.25],
  to: [0, 1, 0, 1.6, 1.2, 0], bar: [0, 0.75, 0, 0, 0.75, 0], bar0: [0, 0.75, 0, 0, 0.25, 0], stealth0: [1.4, 1.5, 0, 0.84, 0.9, 0], latex0: [2.52, 2.7, 0, 0.28, 0.3, 0], to0: [0.21, 0.625, 0, 0.84, 1.3, 0] };
const shaft = (tip, meta, rev, lw) => { const [a, b, c] = SHAFT[tip + (meta ? "" : "0")].slice(rev ? 3 : 0); lw = Math.trunc(lw * 65536) / 65536; return a + b * lw + c * tipRim(tip, meta, lw); };   // (a width is whole sp: a line just as long as its tip needs has no length left only where TeX's hasn't)
const TIP_LINE = 4;   // (pt: the shortest line whose own direction a tip takes, or as long as the tip; and an unpainted one's length)
// (the tips that are only lines)
const isLine = (tip) => tip === "to" || tip === "bar";
// the way a path of two segments or more ends (or starts), a unit vector out of its last (or first) one; null if that
// has no length
function tangent(segs, start) {
  const k = start ? 1 : segs.length - 1, pts = [segs[k - 1].at(-1), ...segs[k].slice(1)];
  if (!start) pts.reverse();
  for (const q of pts) { const x = pts[0][0] - q[0], y = pts[0][1] - q[1], l = Math.hypot(x, y); if (l > 1e-6) return [x / l, y / l]; }
  return null;
}
const same = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= 1e-9;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
export const fmtNum = (x) => { if (!Number.isFinite(x)) fail("a value that isn't finite"); const r = Math.round(x * 100) / 100; return Object.is(r, -0) ? "0" : String(r); };
const xy = (p) => fmtNum(p[0]) + "," + fmtNum(p[1]);
function checkPt(p) {
  if (!p.every(Number.isFinite)) fail("a point that isn't finite");
  if (Math.abs(p[0]) > TIKZ_LIMITS.COORD_MAX || Math.abs(p[1]) > TIKZ_LIMITS.COORD_MAX) fail("a point farther than " + Math.round(TIKZ_LIMITS.COORD_MAX / PT_PER_CM / 100) + " m");
  return p;
}
// (the lexer drops spaces, so "cycle node" and "cycle circle" run together: a word ends where the next operation's begins)
const isWord = (toks, i, w) => { for (let k = 0; k < w.length; k++) if (!(toks[i + k]?.t === "ch" && toks[i + k].v === w[k])) return false; const j = i + w.length, after = toks[j]; return !(after?.t === "ch" && /[A-Za-z]/.test(after.v)) || (w === "cycle" ? OPS : w === "rectangle" || w === "to" ? ["node", "coordinate"] : []).some((x) => isWord(toks, j, x)); };
const OPS = ["node", "coordinate", "circle", "ellipse", "arc", "rectangle", "to", "grid", "plot", "plotcoordinates"];
// ("plot", and "plot coordinates", "plot function", "plot file": the lexer drops spaces, so the words run together)
const isPlot = (toks, i) => ["plot", "plotcoordinates", "plotfunction", "plotfile"].some((w) => isWord(toks, i, w));
// (the index of the ; ending the command that starts at i, at the top level)
// (a \foreach's body when not a {group}: one command up to its ;, or a \foreach, ending where its own body ends)
function bodyEnd(toks, i, hi = toks.length) {
  while (toks[i]?.t === "cs" && toks[i].v === "foreach") {
    let k = i + 1;
    while (k < hi && toks[k].t !== "g") k++;
    if (k + 1 < hi && toks[k + 1]?.t === "g") return k + 1;
    i = k + 1;
  }
  return toEnd(toks, i, hi);
}
function toEnd(toks, i, hi = toks.length) { for (let k = i; k < hi; k++) if (toks[k].t === "ch" && toks[k].v === ";") return k; fail("a command without its ;"); }
function srcOf(toks) { return toks.map((t) => (t.t === "cs" ? "\\" + t.v + " " : t.t === "g" ? "{" + t.v + "}" : t.t === "o" ? "[" + t.v + "]" : t.t === "c" ? "(" + t.v + ")" : t.v)).join(""); }
// \foreach's list: items, with "a,...,b" and "a,b,...,c" ranges
// (the end of the group opened at text[j] (open/close; braces group whatever is inside them), or -1)
function closing(text, j, open, close) {
  let d = 0, bd = 0;
  for (let k = j; k < text.length; k++) {
    const c = text[k];
    if (c === "\\") { k++; continue; }
    if (c === "{") bd++; else if (c === "}") bd--;
    else if (bd === 0 && c === open) d++;
    else if (bd === 0 && c === close && --d === 0) return k;
  }
  return -1;
}
// (the spans of text holding a plot's point, plot[...] (...), whose variable (the plot's variable=, else its statement's,
//  else x) is v)
function plotSpans(text, v) {
  const spans = [], re = /plot(?![A-Za-z])/g;
  let m;
  while ((m = re.exec(text))) {
    let j = m.index + 4; while (/\s/.test(text[j] ?? "")) j++;
    let opt = "";
    if (text[j] === "[") { const k = closing(text, j, "[", "]"); if (k < 0) break; opt = text.slice(j, k + 1); j = k + 1; while (/\s/.test(text[j] ?? "")) j++; }
    if (text[j] !== "(") continue;
    const k = closing(text, j, "(", ")"); if (k < 0) break;
    const from = text.lastIndexOf(";", m.index) + 1;
    const vm = varDecls("plot" + opt).pop() ?? varDecls(text).filter((d) => d.a >= from && d.b <= m.index).pop();
    if ((vm ? vm.v : "x") === v) spans.push([j, k + 1]);
    re.lastIndex = k + 1;
  }
  return spans;
}
// (the variable= declarations in option lists, [...] right after plot, a path command (\\draw[...]) or \\begin{scope}: each
//  [a, b) span of "variable=\\v" and v, in order; one in a node's text, {variable=\\t}, is text, not a declaration)
function varDecls(text) {
  // (a path's or a scope's options, or a plot's: a node's, \\node[label={variable=\\t}], and math's [, $[0,1)$, are not;
  //  nor "plot" in a value or text, label={plot[variable=\\t]}: after "{", "=", "," or "[")
  const out = [], re = /(?:(?<![A-Za-z@\\])plot|\\(?:draw|path|fill|filldraw|clip|shade|shadedraw|pattern|useasboundingbox)(?![A-Za-z@])|\\begin\s*\{scope\})\s*\[/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[0].startsWith("plot") && /[{=,[]\s*$/.test(text.slice(Math.max(0, m.index - 64), m.index))) continue;
    const j = m.index + m[0].length - 1, k = closing(text, j, "[", "]"); if (k < 0) continue;
    // (a plot's options only when a plot follows them, a point, coordinates, a file or a function: "plot[...]" in a
    //  node's text, {Example plot[variable=\\t]}, is text; the options alone, plotSpans' own, are a plot's)
    if (m[0].startsWith("plot") && !/^\s*($|\(|coordinates\b|file\b|function\b)/.test(text.slice(k + 1, k + 64))) { re.lastIndex = k + 1; continue; }
    // (the key itself, at the list's top level, after "[" or ","; one inside braces is another key's value)
    for (const d of text.slice(j, k).matchAll(/variable\s*=\s*\{?\\([A-Za-z@]+)/g)) {
      const before = text.slice(j + 1, j + d.index);
      // (an escaped brace, label={$\\{$}, is a character, not a group)
      let depth = 0; for (let q = 0; q < before.length; q++) { const c = before[q]; if (c === "\\") q++; else depth += c === "{" ? 1 : c === "}" ? -1 : 0; }
      if (depth === 0 && /(?:^|,)\s*$/.test(before)) out.push({ a: j + d.index, b: j + d.index + d[0].length, v: d[1] });
    }
    re.lastIndex = k + 1;
  }
  return out;
}
// (the [start, end) pieces of text outside the spans, in order; one piece, the whole, when there are none)
function outside(text, spans) {
  const out = []; let a = 0;
  for (const [s0, e0] of spans) { out.push([a, s0]); a = e0; }
  out.push([a, text.length]);
  return out;
}
/** A \foreach list's items, its "..." ranges expanded (tikz-plot.mjs's expandForeach): at most `limit` items. */
export function expandList(text, limit = TIKZ_LIMITS.EXPAND, what = "a \\foreach list") {
  return expandForeach(splitOptions(text).map(unbrace), { num: (t) => evalMath(t).v, fail, limit, what });
}
/** Rewrite sampled expressions for evalMath. In fn-at-sum-radians*, r ends the base of a following
 *  power and converts the resulting term to degrees. A product before r belongs to that base too. */
function plotMath(text) {
  if (!/(?:^|[^A-Za-z])r(?![A-Za-z])|[*/^]\s*(?:\+\s*)*-/.test(text)) return text;
  const parents = [], edits = new Map(), suffixes = new Set();
  const newTerm = (start, outer = null) => ({ start, base: start, radians: 0, outer });
  let term = newTerm(0), needsValue = true, afterProduct = false;
  const insert = (at, s) => edits.set(at, (edits.get(at) ?? "") + s);
  const finish = (end) => {
    for (let t = term; t; t = t.outer) {
      if (t.radians) {
        insert(t.start, "deg(");
        insert(t.base, "(deg(".repeat(t.radians - 1) + "(");
        insert(end, ")");
      }
      if (t.outer) insert(end, ")");
    }
  };
  // A group or function argument has its own terms. Keep signs after an operator and in a number's exponent.
  for (const { 0: token, index } of text.matchAll(/(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[a-z]+|\S/gi)) {
    if (token === "r" && !needsValue) {
      suffixes.add(index);
      insert(index, term.radians ? "))" : ")");
      term.radians++;
    } else if (token === "(" || token === "{") {
      parents.push(term);
      term = newTerm(index + 1);
      needsValue = true;
      afterProduct = false;
    } else if (token === ")" || token === "}") {
      finish(index);
      term = parents.pop() ?? newTerm(index + 1);
      needsValue = false;
      afterProduct = false;
    } else if (/^[,:?<>=&|]$/.test(token) || (!needsValue && (token === "+" || token === "-"))) {
      finish(index);
      term = newTerm(index + 1);
      needsValue = true;
      afterProduct = false;
    } else {
      // A minus after *, / or ^ starts an operand that runs to the end of this term.
      // fn-at-radians-neg-div: the denominator's r converts that operand on its own.
      if (afterProduct && token === "-") {
        insert(index, "(");
        term = newTerm(index, term);
      }
      if (!term.radians && (token === "+" || token === "-")) {
        term.start = index;
        term.base = index + 1;
      }
      afterProduct = /^[*/^]$/.test(token) || (afterProduct && token === "+");
      needsValue = /^[+*/^!-]$/.test(token);
    }
  }
  finish(text.length);
  let out = "";
  for (let i = 0; i < text.length; i++) {
    out += (edits.get(i) ?? "") + (suffixes.has(i) ? "" : text[i]);
  }
  return out + (edits.get(text.length) ?? "");
}
function splitSlash(item, n) {
  if (n === 1) return [item];
  const p = item.split("/").map((x) => x.trim());
  if (p.length !== n) fail("a \\foreach item that doesn't have " + n + " parts: " + item);
  return p;
}
// an ellipse's arc from a0 to a1 degrees as cubic Béziers: [[start], [c1, c2, end], ...], split where pgf splits it,
// each quarter turn from a0, but 60 degrees and the rest for a last 90 to 115 (pdflatex 3.1.11a, measured; TeX's
// bounding box holds the control points, so the split shows in it)
function ellipseArc(c, rx, ry, a0, a1) {
  const dir = a1 >= a0 ? 1 : -1, cuts = [a0];
  if (Math.abs(a1 - a0) > 36000) fail("an arc of more than 100 turns");
  for (let q = a0, left; (left = Math.abs(a1 - q)) > 90 + 1e-9; ) cuts.push((q += (left > 115 ? 90 : 60) * dir));
  cuts.push(a1);
  const pt = (a) => [c[0] + rx * Math.cos(a), c[1] + ry * Math.sin(a)];
  const out = [[pt((a0 * Math.PI) / 180)]];
  for (let q = 0; q + 1 < cuts.length; q++) {
    const s = (cuts[q] * Math.PI) / 180, e = (cuts[q + 1] * Math.PI) / 180, k = (4 / 3) * Math.tan((e - s) / 4);
    out.push([[c[0] + rx * (Math.cos(s) - k * Math.sin(s)), c[1] + ry * (Math.sin(s) + k * Math.cos(s))], [c[0] + rx * (Math.cos(e) + k * Math.sin(e)), c[1] + ry * (Math.sin(e) - k * Math.cos(e))], pt(e)]);
  }
  return out;
}
// (a joint inside a circle or an arc, which rounded corners leave alone)
const smooth = (sg) => Object.assign(sg, { smooth: true });
// rounded corners, as pgf's: every joint of the path, of lines or curves and a closed part's start too, is cut back by r on
// both sides (never by less, however short the side: pdflatex draws the same loop) and joined by a quarter circle's curve;
// a side of no length counts as pointing up
function roundCorners(segs, r) {
  const cut = (b, to) => { const x = to[0] - b[0], y = to[1] - b[1], l = Math.hypot(x, y); return l > 1e-9 ? [b[0] + (x * r) / l, b[1] + (y * r) / l] : [b[0], b[1] + r]; };
  const toward = (p, b) => [p[0] + 0.55228475 * (b[0] - p[0]), p[1] + 0.55228475 * (b[1] - p[1])];
  const out = [];
  let a = null, start = null, first = null, at = -1, m0 = null;   // (the point before; the part's start, the point its first side leaves for, its M in out, its start before rounding)
  const corner = (b, from, to, end) => { const p = cut(b, from), q = cut(b, to); out.push(end(p), ["C", toward(p, b), toward(q, b), q]); return q; };
  segs.forEach((s, k) => {
    const next = segs[k + 1], b = s[s.length - 1];
    if (s[0] === "M") { a = start = m0 = b; first = !next || next[0] === "M" ? null : next[0] === "Z" ? b : next[1]; at = out.length; out.push(s); return; }
    if (s[0] === "Z") {
      if (!s.smooth && first && at >= 0) { a = start = corner(start, a, first, (p) => ["L", p]); out[at] = ["M", start]; } else a = start;
      // (a part drawn on from there and closed again rounds that new start, in the same first direction, as pgf's does)
      out.push(s); return;
    }
    const to = s.smooth || !next || next[0] === "M" || next.smooth && next[0] === "Z" ? null : next[0] === "Z" ? m0 : next[1];
    const end = s[0] === "L" ? (p) => ["L", p] : (p) => ["C", s[1], s[2], p];
    if (to) corner(b, s[0] === "L" ? a : s[2], to, end); else out.push(end(b));
    a = b;
  });
  return out;
}
// an arrow tip as an SVG marker, its size following the line width (markerUnits strokeWidth), its colour the stroke's
// (in the picture's units, pt, not the stroke's: TeX's tips grow as a + b·lw, not in proportion to the line, so each is
//  drawn as measured, its line ending inside it, for the two to meet. HEADS, the filled ones, by their outline r (none on
//  a legacy one): its wide end is a·r before the back of its box, its point b·r behind the end point, half as wide as its
//  box less c·r; then a stealth's notch, d of its length behind the point less e·r, or how a latex curves)
const HEADS = { latex: [0.5, 2.0615, 0.8705, 0.1228, 0.0779, 0.6626, 0.5195], latex0: [0, 0, 0, 0.267, 0.133, 0.7, 0.533],
  stealth: [1.6146, 1.424, 1.1231, 0.675, 0.6617], stealth0: [0, 0, 0, 0.625, 0], tri: [0.5, 1, 0.75] };
const SHARP = ' stroke-miterlimit="10"';   // (TeX's corners, sharper than SVG's own)
function headPath(tip, legacy, lw, rev) {
  const [a, b, c, ...k] = HEADS[tip + legacy], r = tipRim(tip, !legacy, lw), L = tipGap(tip, !legacy, lw), B = L - a * r, C = b * r;
  const H = (legacy ? (tip === "latex" ? 1.05 + 1.125 * lw : 1.12 + 1.2 * lw) : tipHalf(tip, lw) + lw / 2) - c * r;
  const P = (x, y) => fmtNum(rev ? x - L : -x) + " " + fmtNum(y), Q = (x, y) => P(C + x * (B - C), y * H);
  const T = P(C, 0), up = P(B, H), down = P(B, -H);
  if (tip === "latex") return "M" + T + "C" + Q(k[0], k[1]) + " " + Q(k[2], k[3]) + " " + up + "L" + down + "C" + Q(k[2], -k[3]) + " " + Q(k[0], -k[1]) + " " + T + "Z";
  return "M" + T + "L" + up + (tip === "stealth" ? "L" + P(k[0] * L - k[1] * r, 0) : "") + "L" + down + "Z";
}
// (n heads, each gap behind the one before; op: the line's or the filling's opacity, rim: the opacity of a filled tip's
//  outline when that is another, or ""; rev: turned round, its wide end in front; old: "0" for a legacy tip, else ""; by: how far
//  before the tip's place the line it is on ends)
function markerSvg(id, tip, color, w, n, gap, op, rim, rev, old, by) {
  const lw = +w, f = fmtNum, ink = (k, o) => " " + k + '="' + color + '"' + (o < 1 ? " " + k + '-opacity="' + f(+o) + '"' : ""), width = (v) => ' stroke-width="' + f(v) + '"';
  // (`to`: two arms curving into its point, `at` behind the line's end, or behind where a turned one's starts)
  const hw = old ? 1.12 + 1.2 * lw : 1.677 + 1.806 * lw, back = old ? 1.05 + 1.125 * lw : 1.6 + 1.2 * lw, at = (rev ? back : 0) + (old ? 0.4 : 0.5) * lw;
  let shape;
  const bar = (old ? 2 : 1.5) + 1.5 * lw, [p, q, t, v] = old ? [0.932, 0.625, 0.2, 0.0625] : [0.816, 0.4, 0.411, 0.117], arm = (x, y) => f((rev ? back : -back) * x - at) + " " + f(hw * y);
  if (tip === "to") shape = '<path d="M' + arm(1, -1) + "C" + arm(p, -q) + " " + arm(t, -v) + " " + arm(0, 0) + "C" + arm(t, v) + " " + arm(p, q) + " " + arm(1, 1) + '" fill="none"' + ink("stroke", op) + width(old ? 0.8 * lw : lw) + ' stroke-linecap="round" stroke-linejoin="round"/>';
  else if (tip === "bar") shape = '<path d="M' + f(-lw / 2) + " " + f(-bar) + "L" + f(-lw / 2) + " " + f(bar) + '"' + ink("stroke", op) + width(lw) + ' stroke-linecap="square"/>';
  // (its outline and its inside as see-through as each other: painted as one)
  else shape = '<path d="' + headPath(tip, old, lw, rev) + '"' + (old ? ink("fill", op) : (rim ? ink("fill", op) + ink("stroke", rim) : ink("fill", 1) + ink("stroke", 1) + (op < 1 ? ' opacity="' + f(+op) + '"' : "")) + width(tipRim(tip, true, lw)) + SHARP) + "/>";
  let heads = "";
  for (let k = n - 1; k >= 0; k--) {
    heads += k ? shape.replace("<path ", '<path transform="translate(-' + f(k * gap) + ' 0)" ') : shape;
  }
  return '<marker id="' + id + '" markerUnits="userSpaceOnUse" refX="' + (-by || 0) + '" refY="0" orient="auto-start-reverse" overflow="visible">' + heads + "</marker>";
}

/** The picture's SVG (in a span.tikz), or throws TikzError naming what the preview doesn't draw. `styles`: the
 * document's \tikzset text so far. */
export function renderTikz(src, opts, R) {
  if (utf8Len(src) > TIKZ_LIMITS.SRC_MAX) throw new TikzError("a picture over " + TIKZ_LIMITS.SRC_MAX / 1024 + " KiB of source");
  const P = new Picture(R, opts);
  let html;
  try {
    let st = P.base();
    if (opts?.styles) P.options(opts.styles, st);
    // (every scope is the picture's too, before every picture, as pdflatex has it)
    P.every("scope", st);
    P.every("picture", st);
    const toks = P.lex(src);
    let i = 0;
    if (toks[0]?.t === "o") { st = P.options(toks[0].v, st); i = 1; }
    P.run(toks, st, 0, i);
    html = P.svg(st);
  } catch (e) {
    // (anything else, a RangeError of a string or the stack among them: this picture's placeholder, not the document's end)
    if (isTikzError(e)) throw e;
    throw new TikzError("a picture the preview couldn't draw (" + (e instanceof RangeError ? "too large" : "an internal error") + ")");
  }
  if (html === null) throw new TikzError("an empty picture");
  return html;
}
