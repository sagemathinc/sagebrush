// Demo renderer: the DemoMachine's output events -> HTML chunks (one per top-level block).
// SECURITY (private prototype; the light review reads this file):
//  - every piece of document text reaches the HTML only through esc() (no raw HTML from the document, ever);
//  - math goes through KaTeX with trust:false, a finite maxSize and maxExpand, strict warnings counted and ignored;
//  - link targets: only http:, https: and mailto: URLs (escaped) and our own "#id" anchors;
//  - colors: a fixed name list or numbers from \definecolor (validated); sizes: parsed numbers with fixed units;
//  - images: only names in the caller's allowlist map (opts.images), never a document-supplied URL;
//  - no eval / new Function anywhere.
// KaTeX's renderToString is given by the host (setKatex): on the site, the shared sagebrush-math.js's copy
let renderToString = null, renderToHTMLTree = null;
// (renderToHTMLTree, optional: KaTeX's layout, read for the sizes of TikZ node text; without it they are estimated)
export function setKatex(f, tree) { renderToString = f; renderToHTMLTree = tree || null; KATEX_KNOWN.clear(); }
import { CAT, isCs, catOf, codeOf, depthOf, setExtKnown, impliedBy } from "./demo-machine.mjs";
// (a command KaTeX draws, for \let to it (core/machine.mjs extMean): asked of KaTeX once per name)
const KATEX_KNOWN = new Map();
setExtKnown((name) => {
  if (!renderToString || !/^[A-Za-z]+$/.test(name)) return false;
  let k = KATEX_KNOWN.get(name);
  // (alone, or with arguments: \mathbb and \frac need them, \big a delimiter; \left and the like stand only in a pair)
  if (k === undefined) { k = /^(?:left|right|middle)$/.test(name) || ["", "{a}", "{a}{b}", "("].some((args) => { try { renderToString("\\" + name + args, { throwOnError: true, strict: "ignore" }); return true; } catch { return false; } }); KATEX_KNOWN.set(name, k); }
  return k;
});
import { needsSaying, ENV_PACKAGE, HARMLESS, STANDARD_CLASSES } from "./packages.mjs";
import { pageOf } from "./page.mjs";
import { TEXT_SYMBOLS, ACCENTS, SIZES, COLORS, JOURNAL_NAMES } from "./symbols.mjs";
import { TikzError, isTikzError, TIKZ_LIMITS, utf8Len, designWidth } from "./tikz-shared.mjs";
import { itemOf, isCodeEnv, UNSUPPORTED_ENVS, stateOf, savedStates, mathPart, inlineHtml, blockHtml, mathFailHtml, whyRejected, staleTitle, STALE_TITLE, isPy, isMagma, isNonSage } from "./sagetex.mjs";

// ------------------------------------------------------------------ helpers
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" };
// eslint-disable-next-line no-control-regex
// (KaTeX's error, as its class attribute: a formula whose text says "katex-error" (\texttt{katex-error}) is no error, as
//  KaTeX writes text with its quotes escaped and never as this attribute)
const KATEX_ERROR = 'class="katex-error"';
// (a KaTeX rendering's visible text: its MathML copy and tags left out)
// (the marks around a \tag's TeX in a reference's text for math, U+0001: never in a document's text, which drops controls)
const TAG_MARK = "\u0001", TAG_TEX = /\u0001/;
const htmlPlain = (h) => h.replace(/<math\b[\s\S]*?<\/math>/g, "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").trim();
export const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/[&<>"']/g, (c) => ESC[c]);
// (esc's inverse, for HTML made here turned back into text)
const UNESC = Object.fromEntries(Object.entries(ESC).map(([c, e]) => [e, c]));
const unesc = (s) => s.replace(/&(?:amp|lt|gt|quot|#39|#x27|apos);/g, (e) => UNESC[e] ?? e);
// (a reference's text as text in math: its markup dropped, its characters as TeX writes them in \text)
const TEX_TEXT = { "\\": "\\textbackslash{}", "{": "\\{", "}": "\\}", $: "\\$", "&": "\\&", "#": "\\#", _: "\\_", "%": "\\%", "^": "\\textasciicircum{}", "~": "\\textasciitilde{}" };
// (a typeset formula in it, KaTeX's span, goes back in as its TeX between $...$, which \text takes: a label like
//  alpha's [ABC$^{+}$23] shows as the bibliography shows it)
const texText = (h) => {
  h = String(h);
  let out = "", i = 0;
  const plain = (t) => unesc(t.replace(/<[^>]*>/g, "")).replace(/[\\{}$&#^_%~]/g, (c) => TEX_TEXT[c]);
  for (let k; (k = h.indexOf('<span class="katex', i)) >= 0;) {
    out += plain(h.slice(i, k));
    // (the span's end: spans counted, as KaTeX's nest)
    let depth = 0, j = k;
    const re = /<span\b|<\/span>/g; re.lastIndex = k;
    for (let m; (m = re.exec(h));) { depth += m[0] === "</span>" ? -1 : 1; if (depth === 0) { j = re.lastIndex; break; } }
    if (j === k) j = h.length;
    const tex = /<annotation encoding="application\/x-tex">([\s\S]*?)<\/annotation>/.exec(h.slice(k, j));
    out += tex ? "$" + unesc(tex[1]) + "$" : plain(h.slice(k, j));
    i = j;
  }
  return out + plain(h.slice(i));
};
const safeUrl = (u) => { const s = String(u).trim(); return /^(https?:\/\/|mailto:)[^\s"'<>\\]*$/i.test(s) && s.length < 2048 ? s : null; };
// (\roman of 0 or less: nothing, as TeX's \romannumeral; past 4999, the number in digits, a bound on the text)
const roman = (n) => { if (n <= 0) return ""; if (n > 4999) return String(n); const v = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]]; let s = ""; for (const [k, r] of v) while (n >= k) { s += r; n -= k; } return s; };
const alph = (n) => (n >= 1 && n <= 26 ? String.fromCharCode(96 + n) : String(n));
const Alph = (n) => alph(n).toUpperCase();
// enumitem's key=value options on a list, \begin{enumerate}[label=(T\arabic*),start=6,leftmargin=*]: its label and
// reference templates and its start, the other keys (spacing, alignment, fonts) accepted and not drawn. A part without
// "=" counts only if it is one of enumitem's own keys (nosep, wide, ...): otherwise (a beamer overlay, the enumerate
// package's [(a)] shorthand) the argument isn't enumitem's, and null leaves it as before
const ENUMITEM_FLAGS = new Set(["nosep", "noitemsep", "nolistsep", "wide", "resume", "resume*", "first", "first*", "before", "after"]);
function splitTop(s) {
  const out = []; let d = 0, cur = "";
  for (const ch of s) { if (ch === "{") d++; else if (ch === "}") d--; if (ch === "," && d === 0) { out.push(cur); cur = ""; } else cur += ch; }
  out.push(cur);
  return out;
}
function enumitemOpts(s) {
  const o = {};
  for (const part of splitTop(s)) {
    const m = /^\s*([A-Za-z]+\*?)\s*(?:=([\s\S]*))?$/.exec(part);
    if (!m) { if (part.trim() === "") continue; return null; }
    if (m[2] === undefined) { if (!ENUMITEM_FLAGS.has(m[1])) return null; continue; }
    let v = m[2].trim();
    if (v.startsWith("{") && v.endsWith("}")) v = v.slice(1, -1);
    o[m[1]] = v;
  }
  return o;
}
// (a label or reference template with the item's number in place of \arabic*, \alph*, \Alph*, \roman*, \Roman*)
const labelFill = (t, n) => t.replace(/\\(arabic|alph|Alph|roman|Roman) *\*/g, (_, f) => f === "arabic" ? String(n) : f === "alph" ? alph(n) : f === "Alph" ? Alph(n) : f === "roman" ? roman(n) : roman(n).toUpperCase());
// a TeX dimension -> CSS (fixed units only), or null; rel = the length of 1\textwidth in CSS (a percentage)
const OV_STEPS_MAX = 100;   // (a frame's steps, at most)
// beamer's frames, blocks and overlay commands are engine/beamer.mjs, installed by the host (installBeamer): the worker
// when a render says it needs them (needBeamer: the class beamer, or an overlay command met), and then renders again;
// the CLI and the tests at once. Until then they render as an unknown environment or command would
const BEAMER_CMDS = new Set(["only", "uncover", "visible", "invisible", "pause", "onslide", "alt"]);
let beamer = false;
export function installBeamer(m) { m.install(Renderer.prototype, CMDS, { esc, OV_STEPS_MAX }); beamer = true; }
// Package-specific rendering stays in the worker's optional algorithms chunk.
export let algorithms;
export function installAlgorithms(m) { algorithms = m; }
// TikZ's drawing is engine/figures.mjs (tikz.mjs), installed by the host (installFigures) as beamer's is: until then a
// tikzpicture is a placeholder and the render says it needs the figures (needFigures), and the host renders it again
let figures = false;
export function installFigures(m) { m.install(Renderer.prototype); figures = true; }
// journal classes' front matter (revtex, aastex, elsarticle) is engine/frontmatter.mjs, installed as beamer's is: until
// then such a document's title block is the article's, and the render says it needs it (needFrontmatter)
const FM_CLASS = /^(revtex4-[12]|aastex\d*|elsarticle)$/;
let frontmatter = false;
export function installFrontmatter(m) { m.install(Renderer.prototype, CMDS, { esc, Flow }); frontmatter = true; }
// geometry's options (engine/geometry.mjs) are a chunk too, installed by the host (installGeometry): until then a
// document that loads geometry has its class's page and the render says it needs it (needGeometry)
let geometry = null;
export function installGeometry(m) { geometry = m.install(); }
// the journal abbreviations' text (\apj: "ApJ") is engine/journals.mjs, installed by the host (installJournals) as the
// figures are: until then a journal's name shows as written and the render says it needs them (needJournals)
let journals = null;
// (AASTeX 6 and later: aastex6, aastex62, aastex63, aastex631, aastex701 print the same forms. The unversioned aastex
//  class is AASTeX 5.x, whose forms differ (\apjl is "ApJ" there): no table, so its names are said as unknown, as before)
const journalFamily = (cls) => (cls === "mnras" ? "mnras" : /^aastex[67]\d*$/.test(cls ?? "") ? "aastex" : null);
export function installJournals(m) { journals = m.install(); }
// natbib's citations (engine/natbib.mjs) are a chunk too, installed by the host (installNatbib): until then a document
// that loads natbib is cited as LaTeX's own \cite would and the render says it needs it (needNatbib)
let natbib = false;
export function installNatbib(m) { m.install(Renderer.prototype, { esc, htmlPlain, TAG_MARK }); natbib = true; }
// (a preamble as LaTeX reads it: the spaces between its entries dropped (inside braces they are the entries' own),
//  then each *{n}{cols} at brace depth 0 repeated, nested ones too, n at most 50, in at most 4,000 characters)
function expandStars(s) {
  let t = "";
  for (let d = 0, k = 0; k < s.length; k++) { const c = s[k]; if (c === "{") d++; else if (c === "}") d--; if (d > 0 || !/\s/.test(c)) t += c; }
  for (let guard = 0; guard < 400; guard++) {
    let i = -1;
    for (let d = 0, k = 0; k < t.length - 1; k++) { if (t[k] === "{") d++; else if (t[k] === "}") d--; else if (d === 0 && t[k] === "*" && t[k + 1] === "{") { i = k; break; } }
    if (i < 0) break;
    const e1 = braceEnd(t, i + 1);
    if (e1 < 0 || t[e1 + 1] !== "{") break;
    const e2 = braceEnd(t, e1 + 1);
    if (e2 < 0) break;
    const rep = t.slice(e1 + 2, e2).repeat(Math.max(0, Math.min(50, texCount(t.slice(i + 2, e1)) || 0)));
    if (t.length - (e2 + 1 - i) + rep.length > 4000) break;
    t = t.slice(0, i) + rep + t.slice(e2 + 1);
    // (a repeated part's own spaces are the preamble's too)
    let u = ""; for (let d = 0, k = 0; k < t.length; k++) { const c = t[k]; if (c === "{") d++; else if (c === "}") d--; if (d > 0 || !/\s/.test(c)) u += c; } t = u;
  }
  return t;
}
// (the index of the brace closing the one at i, or -1)
function braceEnd(s, i) { for (let d = 0, q = i; q < s.length; q++) { if (s[q] === "{") d++; else if (s[q] === "}" && --d === 0) return q; } return -1; }
// (a TeX <number> as written: decimal, 'octal, "hex, or a \numexpr (nested ones too: each opens a parenthesis, its
//  \relax closes it) of such numbers with + - * / and parentheses; TeX rounds a division half away from zero); else NaN
function texCount(t) {
  t = String(t).trim();
  const num = (x) => (x[0] === "'" ? parseInt(x.slice(1), 8) : x[0] === '"' ? parseInt(x.slice(1), 16) : parseInt(x, 10));
  if (!/^\\numexpr/.test(t)) { const m = /^([-+]?)\s*('[0-7]+|"[0-9A-F]+|\d+)/.exec(t); return m ? (m[1] === "-" ? -1 : 1) * num(m[2]) : NaN; }
  const src = t.replace(/\\numexpr/g, "(").replace(/\\relax/g, ")");
  if (/[^-+*/()0-9A-F'"\s]/.test(src)) return NaN;
  const tok = src.match(/'[0-7]+|"[0-9A-F]+|\d+|[-+*/()]/g) ?? []; let k = 0;
  const atom = () => { const x = tok[k++]; if (x === undefined) return NaN; if (x === "(") { const v = sum(); if (tok[k] === ")") k++; return v; } if (x === "-") return -atom(); if (x === "+") return atom(); return num(x); };
  const prod = () => { let v = atom(); while (tok[k] === "*" || tok[k] === "/") { const o = tok[k++], r = atom(); if (o === "*") v *= r; else { const q = v / r; v = Math.sign(q) * Math.round(Math.abs(q)); } } return v; };
  const sum = () => { let v = prod(); while (tok[k] === "+" || tok[k] === "-") { const o = tok[k++], r = prod(); v = o === "+" ? v + r : v - r; } return v; };
  const v = sum(); return Number.isFinite(v) ? v : NaN;
}
function cssDim(s) {
  const m = /^\s*(-?(?:\d+\.?\d*|\.\d+))\s*(pt|mm|cm|in|em|ex|bp|pc|px|sp|\\textwidth|\\linewidth|\\columnwidth|\\hsize|\\textheight)?/.exec(String(s));
  if (!m) return null;
  let v = parseFloat(m[1]); const u = m[2] || "pt";
  if (!Number.isFinite(v)) return null;
  if (u.startsWith("\\")) { if (u === "\\textheight") return Math.max(-100, Math.min(100, v * 60)).toFixed(2) + "vh"; return Math.max(-100, Math.min(100, v * 100)).toFixed(2) + "%"; }
  const pt = { pt: 1, bp: 1.00375, pc: 12, mm: 2.84528, cm: 28.4528, in: 72.27, px: 0.75, sp: 1 / 65536, em: 10, ex: 4.3 }[u];
  v = Math.max(-2000, Math.min(2000, v * pt));
  return (u === "em" || u === "ex") ? (parseFloat(m[1]).toFixed(3) + u) : v.toFixed(2) + "pt";
}
// (a beamer column's width: a length, or a bare number, what is left of 0.5\textwidth once \textwidth has expanded to
//  nothing in the preview: a share of the frame's width)
// (a column's width as TeX reads it: a sign, a decimal comma, a bare \textwidth (1 of it), a bare number (that share of the
//  line, the short form's own))
const colWidth = (t) => {
  const m = /^\s*([-+\s]*)/.exec(String(t)), neg = (m[1].match(/-/g) ?? []).length % 2 === 1;
  const s = String(t).slice(m[0].length).trim().replace(/^(\d*),(\d)/, "$1.$2"), u = /^\\(?:textwidth|linewidth|columnwidth|hsize)\b/.test(s) ? "1" + s : s;
  if (neg) return "0%";
  return /^(?:\d+\.?\d*|\.\d+)$/.test(u) ? Math.max(0, Math.min(100, parseFloat(u) * 100)).toFixed(2) + "%" : cssDim(u) || "100%";
};
// (beamer's column alignments: the last of t, T, b, c in the options)
const colAlign = (op) => { let a = ""; for (const x of op.split(",")) if (/^\s*[tTbc]\s*$/.test(x)) a = x.trim(); return a; };
const dimPt = (s) => { const m = /^\s*(-?(?:\d+\.?\d*|\.\d+))\s*(pt|mm|cm|in|em|ex|bp|pc|px)?/.exec(String(s)); if (!m) return null; const k = { pt: 1, bp: 1.00375, pc: 12, mm: 2.84528, cm: 28.4528, in: 72.27, px: 0.75, em: 10, ex: 4.3 }[m[2] || "pt"]; const v = parseFloat(m[1]) * k; return Number.isFinite(v) ? Math.max(-5000, Math.min(5000, v)) : null; };

// ------------------------------------------------------------------ events -> tree
// node: {t:"x",v} token | {t:"g",kids} brace group | {t:"e",env,user,kids} | {t:"s",cmd,star,kids} title/footnote/caption
//       {t:"v",text} \verb | {t:"V",env,text} verbatim | {t:"L",key} | {t:"R",cmd,key,opt} | {t:"doc"} | {t:"cls",cls,opt}
// items: SageTeX S1's code items, numbered here in expansion order (the order they run in)
// (a source position marker, {k:"pos", at}, isn't a node: it goes on the next node as n.p, so arguments read past it)
export function buildTree(events, items = []) {
  const root = { t: "g", kids: [] }; const st = [root];
  let pos = -1, last = -1;   // (last: the latest marker, kept: a code item's source position, it.at)
  // (an \input file's line, {k:"fpos", file, line}, or back in the main file, {file: null}: on the next node as n.fp)
  let fp;
  const top = () => st[st.length - 1];
  // (the \begin's that no \end ever closes, the tree's way: an \end closes the latest open one of its name and any
  //  begun after it; such a one begun in a brace group ends with the group, below)
  const open = [], unended = new Set();
  for (const e of events) {
    if (typeof e !== "object") continue;
    if (e.k === "be") open.push(e);
    else if (e.k === "ee") { let i = open.length - 1; while (i >= 0 && open[i].env !== e.env) i--; if (i >= 0) open.length = i; }
  }
  for (const e of open) unended.add(e);
  for (const e of events) {
    const before = top().kids.length, at = top();
    if (typeof e === "number") { top().kids.push({ t: "x", v: e }); if (pos >= 0) { at.kids[before].p = pos; pos = -1; } if (fp !== undefined) { at.kids[before].fp = fp; fp = undefined; } continue; }
    if (e.k === "pos") { pos = last = e.at; continue; }
    if (e.k === "fpos") { fp = e.file ? { file: e.file, line: e.line } : null; continue; }
    switch (e.k) {
      case "o": { const g = { t: "g", kids: [] }; top().kids.push(g); st.push(g); break; }
      // (a group's end closes it, and the environments begun in it that no \end ever closes: \author{A\begin{x} B}, as
      //  IEEEtran's \linebreakand writes it, else such an environment took the rest of the document into the group. One
      //  that an \end closes later stays open, as LaTeX keeps it: beamer's \only<1>{\begin{description}} ... \end)
      case "c": { let i = st.length - 1; while (i > 0 && st[i].t === "e" && st[i].unended) i--; if (i > 0 && st[i].t === "g") st.length = i; break; }
      case "be": { const n = { t: "e", env: e.env, user: !!e.user, kids: [] }; if (unended.has(e)) n.unended = true; top().kids.push(n); st.push(n); break; }
      case "ee": { let i = st.length - 1; while (i > 0 && !(st[i].t === "e" && st[i].env === e.env)) i--; if (i > 0) st.length = i; break; }
      case "sec": { const n = { t: "s", cmd: e.cmd, star: !!e.star, short: e.short, runin: e.runin, num: e.num, lvl: e.lvl, nonum: !!e.nonum, kids: [] }; top().kids.push(n); st.push(n); break; }
      case "eot": { let i = st.length - 1; while (i > 0 && st[i].t !== "s") i--; if (i > 0) st.length = i; break; }
      case "verb": top().kids.push({ t: "v", text: e.text }); break;
      case "colcounter": top().counter = true; break;
      case "ctr": top().kids.push({ t: "C", name: e.name, v: e.v, add: e.add }); break;
      case "rsc": top().kids.push({ t: "K", name: e.name, num: e.num }); break;
      case "ctrstep": top().kids.push({ t: "C+", name: e.name }); break;
      case "verbenv": {
        const v = { t: "V", env: e.env, text: e.text };
        if (isCodeEnv(e.env)) { v.n = items.length; v.it = itemOf(e); v.it.at = last; items.push(v.it); }
        top().kids.push(v); break;
      }
      case "sage": { const it = itemOf(e); it.at = last; top().kids.push({ t: "S", n: items.length, it }); items.push(it); break; }
      case "sageunsup": top().kids.push({ t: "U", name: e.name, msg: e.msg }); break;
      // (PythonTeX: a stale result read back begins (on) or ends; what is drawn in between is faded, R3-4)
      case "z": top().kids.push({ t: "Z", on: e.on }); break;
      case "label": top().kids.push({ t: "L", key: e.key, spec: e.spec }); break;
      case "ref":
        top().kids.push({ t: "R", cmd: e.cmd, key: e.key, opt: e.opt, ...(e.pre ? { pre: e.pre } : {}), star: !!e.star, ...(e.all ? { all: true } : {}) }); break;
      case "doc": st.length = 1; root.kids.push({ t: "doc" }); break;
      case "cls": top().kids.push({ t: "cls", cls: e.cls, opt: e.opt }); break;
      case "algEnv": if (at.env === e.env && !before) { at.user = false; at.algorithm = true; } break;
      case "algCmd": top().kids.push({ t: "x", v: e.v, algCmd: e.cmd }); break;
      case "natbib": top().kids.push({ t: "natbib", opt: e.opt }); break;
      case "fmt": top().kids.push({ t: "fmt", name: e.name, tpl: e.tpl }); break;
      case "amsthm": top().kids.push({ t: "amsthm" }); break;
      case "geom": top().kids.push({ t: "geom", opt: e.opt }); break;
      case "pkg": top().kids.push({ t: "pkg", names: e.names, where: e.where || {} }); break;
      // (a Magma name the document defines itself: ours is off for it, said once by check and the editor)
      case "own": top().kids.push({ t: "own", name: e.name }); break;
      case "err": top().kids.push({ t: "err", code: e.code, name: e.name, text: e.text, bm: e.bm }); break;
      default: break;
    }
    if (fp !== undefined && at.kids.length > before) { at.kids[before].fp = fp; fp = undefined; }
    if (pos >= 0 && at.kids.length > before) { at.kids[before].p = pos; pos = -1; }
  }
  return root.kids;
}

// ------------------------------------------------------------------ the flow (paragraphs and blocks)
const styleKey = (s) => (s.inh ? "^" + s.inh : "") + (s.f || "") + (s.b ? "b" : "") + (s.i ? "i" : "") + (s.sl ? "l" : "") + (s.sc ? "c" : "") + (s.u ? "u" : "") + (s.st ? "s" : "") + "|" + (s.size || "") + "|" + (s.color || "");
// (the sizes' factors, style.ts's .sz-* rules: for text inside a span that already has a size (innerCtx's "inh"), a
//  size switch there is its factor over that size's, so \normalsize in a \large box is normal, not large)
const SIZE_EM = { "sz-tiny": 0.5, "sz-script": 0.7, "sz-foot": 0.8, "sz-small": 0.9, "": 1, "sz-large": 1.2, "sz-Large": 1.44, "sz-LARGE": 1.73, "sz-huge": 2.07, "sz-Huge": 2.49 };
function styleOpen(s) {
  const cls = [];
  if (s.f === "tt") cls.push("tt"); else if (s.f === "sf") cls.push("sf");
  if (s.b) cls.push("b"); if (s.i) cls.push("it"); if (s.sl) cls.push("sl"); if (s.sc) cls.push("sc"); if (s.u) cls.push("ul"); if (s.st) cls.push("so");
  // (size: "=" the span around's own; with inh, the switch's factor over inh's as an em size; else its class)
  let fs = "";
  for (const p of String(s.size || "").split(" ").filter(Boolean)) {
    if (p === "=") continue;
    if (s.inh && Object.hasOwn(SIZE_EM, p)) { fs = (SIZE_EM[p] / (SIZE_EM[s.inh] ?? 1)).toFixed(4) + "em"; continue; }
    cls.push(p);
  }
  if (s.inh && s.size === "") fs = (1 / (SIZE_EM[s.inh] ?? 1)).toFixed(4) + "em";
  const style = (s.color ? "color:" + s.color + ";" : "") + (fs ? "font-size:" + fs : "");
  if (!cls.length && !style) return null;
  return "<span" + (cls.length ? ' class="' + cls.join(" ") + '"' : "") + (style ? ' style="' + style.replace(/;$/, "") + '"' : "") + ">";
}
// (a bibliography label's width in em, roughly a serif font's: wide for capitals, narrow for brackets; errs wide)
function labelEm(t) { let w = 0.56 + 0.5; for (const c of String(t)) w += /[A-Z]/.test(c) ? 0.75 : /[a-z0-9]/.test(c) ? 0.52 : 0.4; return w; }
function typo(s) {   // TeX's ligatures for text (not typewriter)
  return s.replace(/!`/g, "¡").replace(/\?`/g, "¿").replace(/---/g, "—").replace(/--/g, "–").replace(/``/g, "“").replace(/''/g, "”")
    .replace(/`/g, "‘").replace(/'/g, "’");
}
function serializeRuns(runs) {
  let out = "", i = 0;
  while (i < runs.length) {
    const k = runs[i].k, tt = !!runs[i].tt; let body = "", txt = "", j = i;
    for (; j < runs.length && runs[j].k === k; j++) {
      const r = runs[j];
      if (r.raw) { if (txt) { body += esc(tt ? txt : typo(txt)); txt = ""; } body += r.s; } else txt += r.s;
    }
    if (txt) body += esc(tt ? txt : typo(txt));
    const o = styleOpen(runs[i].st);
    out += o ? o + body + "</span>" : body;
    i = j;
  }
  return out;
}
// (a reader of the preview is told a page ends there (board's A1); it shows as a line (style.ts))
export const NEWPAGE = '<div class="newpage" role="separator" aria-label="Page break"></div>';
// (PythonTeX R3-4: what is drawn inside a stale result read back is faded, by the results pass's chunk
//  (engine/pythontex.mjs, installStale): {on(on), s(style), b(block html)}; nothing without it)
let Z = null;
export const installStale = (z) => { Z = z; };
const zst = (st) => (Z ? Z.s(st) : st);
class Flow {
  // (pos: the source offset of the latest node walked; rootPos[k]: the offset where top-level item k began, or -1)
  constructor(inline = false) { this.inline = inline; this.root = { items: [] }; this.stack = [this.root]; this.runs = null; this.noindent = false; this.pcls = ""; this.pos = -1; this.parPos = -1; this.rootPos = []; }
  atRoot(p) { if (this.cur() === this.root) this.rootPos[this.root.items.length - 1] = p; }
  cur() { return this.stack[this.stack.length - 1]; }
  ensure(st) { if (!this.runs) { this.runs = []; this.pni = this.noindent; this.noindent = false; this.afterDisplay = false; this.pal = st ? st.al || "" : ""; this.parPos = this.pos; } }
  // (a run keeps its style as it was then: a switch later in the paragraph (\small, \normalsize, \bfseries) changes
  //  the style object the text before it was given, not that text)
  text(s, st) { if (!s) return; st = { ...zst(st) }; this.ensure(st); this.runs.push({ s, st, k: styleKey(st), tt: st.f === "tt", raw: false }); }
  space(st) {
    if (!this.runs || !this.runs.length) return;
    st = { ...zst(st) };
    const last = this.runs[this.runs.length - 1];
    if (!last.raw && (last.s.endsWith(" ") || last.s.endsWith(" "))) return;
    this.runs.push({ s: " ", st, k: styleKey(st), tt: st.f === "tt", raw: false });
  }
  html(h, st) { st = { ...zst(st) }; this.ensure(st); this.runs.push({ s: h, st, k: styleKey(st), raw: true }); }
  par() {
    if (!this.runs) return;
    const runs = this.runs; this.runs = null;
    while (runs.length && !runs[runs.length - 1].raw && runs[runs.length - 1].s === " ") runs.pop();
    const h = serializeRuns(runs);
    // (a \pagebreak met in this paragraph: the page breaks after it (TeX: after that line))
    const pg = this.pgAfter; this.pgAfter = false;
    if (!h.trim()) { if (pg) this.pageBreak(); return; }
    if (this.inline) { const it = this.cur().items; if (it.length) it.push(" "); it.push(h); return; }
    const cls = [this.pni ? "ni" : "", this.pal ? "al-" + this.pal : ""].filter(Boolean).join(" ");
    this.cur().items.push('<div class="p' + (cls ? " " + cls : "") + '">' + h + "</div>");
    this.atRoot(this.parPos);
    if (pg) this.pageBreak();
  }
  // (a page break: none on an empty page (TeX's \newpage there does nothing: two in a row, or one before anything, make
  //  no blank page), nor after everything (finish))
  pageBreak() {
    this.par();
    // (the page's end: its notes, the renderer's (onBreak: the title's notes and the footnotes so far), before the break)
    if (this.onBreak) this.onBreak(this);
    const it = this.cur().items;
    if (it[it.length - 1] === NEWPAGE || (this.cur() === this.root && !it.length)) return;
    it.push(NEWPAGE); this.atRoot(this.pos);
  }
  block(h) { this.par(); this.cur().items.push(Z ? Z.b(h) : h); this.atRoot(this.pos); }
  open(tag, attrs = "", head = "") { this.par(); const b = { tag, attrs, head, tail: "", items: [], pos: this.pos }; this.stack.push(b); return b; }
  close(b) {
    this.par();
    if (!this.stack.includes(b)) return;
    while (this.stack.length > 1) {
      const x = this.stack.pop();
      this.cur().items.push("<" + x.tag + x.attrs + ">" + x.head + x.items.join("") + x.tail + "</" + x.tag + ">");
      this.atRoot(x.pos ?? -1);
      if (x === b) break;
    }
  }
  finish() {
    this.par(); while (this.stack.length > 1) this.close(this.cur());
    if (this.root.items[this.root.items.length - 1] === NEWPAGE) { this.root.items.pop(); this.rootPos.length = this.root.items.length; }
    return this.root.items;
  }
  inlineHtml() { return this.finish().join(""); }
}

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
export function tikzLabel(text, font = {}, macros = {}, macroSig = "", stats = { katexErrors: 0, katexErrorSamples: [], katexWarnings: 0 }) {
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
  if (!src) return { html: "", w: 0, h: 0, d: 0 };
  const { html, undef } = texMath(src, false, macros, macroSig, stats);
  if (undef.length || html.includes(KATEX_ERROR)) throw new TikzError("a node's text KaTeX can't typeset: " + text.slice(0, 60));
  if (!renderToHTMLTree) {
    // (no layout tree: an estimate that errs large, half an em a character, a full line's height and depth)
    return { html, w: 5.5 * [...text.replace(/[$\\{}]/g, "")].length, h: 7.5, d: 2.5 };
  }
  let tree;
  try { tree = renderToHTMLTree(src, { displayMode: false, throwOnError: true, trust: false, maxSize: 20, maxExpand: 1000, strict: "ignore", macros: Object.assign({}, macros) }); }
  catch { throw new TikzError("a node's text KaTeX can't typeset: " + text.slice(0, 60)); }
  return { html, w: 10 * treeWidth(tree), h: 10 * Math.max(0, tree.height), d: 10 * Math.max(0, tree.depth) };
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
      const t = renderToHTMLTree(fam === "mathnormal" ? esc1 : "\\" + (fam.startsWith("math") ? fam : fam === "text" ? "text" : fam) + "{" + esc1 + "}", { throwOnError: true, strict: "ignore" });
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

// ------------------------------------------------------------------ KaTeX
const KCACHE = new Map();
// (an accent before a font command with its own argument, unbraced, \bar\mathbb F: KaTeX refuses it ("Unexpected end
//  of input in a macro argument"). It comes most often from a macro, \bar\F with \newcommand{\F}{\mathbb F}, which TeX
//  takes as \bar{\mathbb F} (the macro is the accent's one-token argument) and the preview has expanded before KaTeX;
//  written out, plain LaTeX takes it too (amsmath refuses it). Braced here, before KaTeX: the font command's argument is
//  read as TeX reads it, a group or one token, and a font command as that token brings its own (\mathbf\mathit x); the
//  argument is rewritten in turn (\bar\mathrm{\hat\mathcal O}), at most ACCENT_NEST groups deep, past which it is left
//  as written. Anything else, and a source TeX would refuse, is left as written)
const ACCENT_CS = "bar|hat|tilde|vec|dot|ddot|check|breve|acute|grave|mathring|widehat|widetilde|overline|underline";
const FONT_CS = "mathbb|mathcal|mathrm|mathbf|mathit|mathsf|mathtt|mathfrak|mathscr|boldsymbol|bm|operatorname";
const ACCENT_FONT = new RegExp("\\\\(" + ACCENT_CS + ")(?![A-Za-z])\\s*\\\\(" + FONT_CS + ")(?![A-Za-z])\\s*", "g");
const FONT_TOKEN = new RegExp("^\\\\(?:" + FONT_CS + ")(?![A-Za-z])\\s*");
export const ACCENT_NEST = 16;
// (the argument starting at j, as TeX reads it, made explicit for KaTeX: [end, its text braced], or null. A group has the
//  pairs inside it braced in turn; a font command as the token takes its own argument ({\mathit{x}} for \mathit x);
//  one token otherwise. depth: how many arguments deep, at most ACCENT_NEST)
function accentArg(src, j, depth) {
  if (depth > ACCENT_NEST) return null;
  if (src[j] === "{") {
    let d = 0;
    for (let k = j; k < src.length; k++) { const c = src[k]; if (c === "\\") { k++; continue; } if (c === "{") d++; else if (c === "}" && --d === 0) return [k + 1, "{" + braceAccentFonts(src.slice(j + 1, k), depth + 1) + "}"]; }
    return null;
  }
  if (src[j] === "\\") {
    const f = FONT_TOKEN.exec(src.slice(j));
    if (f) { const r = accentArg(src, j + f[0].length, depth + 1); return r && [r[0], "{" + f[0].trimEnd() + r[1] + "}"]; }
    const w = /^\\([A-Za-z]+|.)/.exec(src.slice(j)); return w ? [j + w[0].length, "{" + w[0] + "}"] : null;
  }
  if (j >= src.length || /[}\s^_&]/.test(src[j])) return null;
  const e = j + String.fromCodePoint(src.codePointAt(j)).length;
  return [e, "{" + src.slice(j, e) + "}"];
}
export function braceAccentFonts(src, depth = 0) {
  if (!src.includes("\\")) return src;
  const re = new RegExp(ACCENT_FONT.source, "g");
  let out = "", at = 0, m;
  while ((m = re.exec(src))) {
    const r = accentArg(src, m.index + m[0].length, depth);
    if (!r) continue;
    out += src.slice(at, m.index) + "\\" + m[1] + "{\\" + m[2] + r[1] + "}";
    at = r[0]; re.lastIndex = r[0];
  }
  return at ? out + src.slice(at) : src;
}
const macroHash = (t) => {
  let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = (Math.imul(b, 33) + c) | 0; }
  return t.length + ":" + (a >>> 0).toString(36) + ":" + (b >>> 0).toString(36);
};
// (-> { html, undef }: undef, the control sequences KaTeX doesn't know (at most UNDEF_MAX), which with throwOnError: false it shows as
//  its name in errorColor without a katex-error (pdfLaTeX: "! Undefined control sequence."); named from the ParseError
//  of a render with throwOnError: true, the formula then rendered as before. A katex-error: KaTeX can't typeset it)
export const UNDEF_MAX = 8;
function texMath(src, display, macros, macroSig, stats) {
  src = braceAccentFonts(src);
  const key = (display ? "D" : "I") + macroSig + "\u0000" + src;
  let hit = KCACHE.get(key);
  if (hit === undefined) {
    let warnings = 0, html, undef = [];
    const opts = (throwOnError) => ({ displayMode: display, throwOnError, trust: false, maxSize: 20, maxExpand: 1000,
      strict: () => { warnings++; return "ignore"; }, macros: Object.assign({}, macros), output: "htmlAndMathml" });
    try { html = renderToString(src, opts(true)); }
    catch (e0) {
      // (the others after the first: each named in turn, made known as KaTeX shows it, text, at most UNDEF_MAX)
      const found = [], more = Object.assign({}, macros), U = "Undefined control sequence: ";
      for (let e = e0; e && String(e.rawMessage).startsWith(U) && found.length < UNDEF_MAX; ) {
        const u = String(e.rawMessage).slice(U.length); found.push(u); more[u] = "\\text{}"; e = null;
        try { renderToString(src, { ...opts(true), macros: Object.assign({}, more) }); } catch (e1) { e = e1; }
      }
      warnings = 0;
      try { html = renderToString(src, opts(false)); } catch (e) { html = '<span class="katex-error">' + esc(String(e && e.message || e).slice(0, 200)) + "</span>"; }
      if (!html.includes(KATEX_ERROR)) undef = found;
    }
    stats.katexWarnings += warnings;
    hit = { html, undef };
    if (KCACHE.size > 20000) KCACHE.clear();
    KCACHE.set(key, hit);
  }
  if (hit.html.includes(KATEX_ERROR)) { stats.katexErrors++; if (stats.katexErrorSamples.length < 5) stats.katexErrorSamples.push(src.slice(0, 120)); }
  return hit;
}

// ------------------------------------------------------------------ the renderer
const SPACING_ACCENTS = { "~": "~", "^": "^", "'": "´", "`": "`", "\"": "¨", "=": "¯", ".": "˙", u: "˘", v: "ˇ", H: "˝", c: "¸", r: "˚" };
const KATEX_ENVS = new Set(["array", "darray", "matrix", "pmatrix", "bmatrix", "Bmatrix", "vmatrix", "Vmatrix", "smallmatrix", "subarray", "cases", "dcases", "rcases", "drcases",
  "aligned", "alignedat", "gathered", "split", "CD", "equation", "equation*", "align", "align*", "gather", "gather*", "alignat", "alignat*"]);
const MATH_ENVS = new Set(["equation", "equation*", "align", "align*", "gather", "gather*", "multline", "multline*", "eqnarray", "eqnarray*",
  "displaymath", "flalign", "flalign*", "alignat", "alignat*", "math"]);
const LIST_ENVS = new Set(["itemize", "enumerate", "description", "list", "compactitem", "compactenum", "inparaenum", "asparaenum"]);
// (a counter stepped as TeX's \advance by 1 does it, on a 32-bit register: 2147483647 steps to -2147483648)
const step = (v) => (v + 1) | 0;
// (a hyperref target name as an id: ht- and its letters, digits and hyphens, any other character as _ and its code and
//  _, so distinct names never share one and the page's sanitizer keeps it (safe-preview.ts); a long name, hl-: its
//  start and two hashes of all of it. noHt: a copy of a title (the contents, \nameref) without its targets, the
//  heading's own the one linked to)
const fnv = (s, h) => { for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619) >>> 0; return h.toString(36); };
const htId = (name) => {
  const n = String(name).trim(), e = n.replace(/[^A-Za-z0-9-]/gu, (c) => "_" + c.codePointAt(0).toString(16) + "_");
  return e.length <= 160 ? "ht-" + e : "hl-" + e.slice(0, 100) + "-" + fnv(n, 2166136261) + "-" + fnv(n, 0x2545f491);
};
const HT_SPAN = /<span id="h[tl]-[\w-]+"><\/span>/g;
const noHt = (h) => (h.includes('<span id="h') ? h.replace(HT_SPAN, "") : h);
// (the first line marker in a node list, depth first: where a group of nodes starts in its file)
const firstMark = (ns) => { for (const n of ns || []) { if (n.p !== undefined || n.fp !== undefined) return n; const k = firstMark(n.kids); if (k) return k; } return null; };
const SEC_LEVEL = { part: -1, chapter: 0, section: 1, subsection: 2, subsubsection: 3, paragraph: 4, subparagraph: 5 };
const NOOP = new Set(["arraybackslash", "sb@zpt", "relax", "protect", "makeatletter", "makeatother", "sloppy", "fussy", "nobreak", "allowbreak", "frenchspacing", "nonfrenchspacing",
  "ignorespaces", "leavevmode", "null", "vfill", "vfil", "nopagebreak", "nolinebreak", "indent",
  "makeindex", "makeglossary", "maketitle@", "frontmatter", "mainmatter", "backmatter", "normalsize", "selectfont",
  "flushbottom", "raggedbottom", "strut", "unskip", "hss", "hfilneg", "break", "filbreak", "goodbreak", "noindent@", "centerline@", "displaystyle", "textstyle", "boldmath", "unboldmath",
  "thicklines@", "listoffigures", "listoftables", "FloatBarrier", "vss", "smallskipamount", "ifhmode", "fi", "else",
  ]);
// LaTeX's length registers: in a valid document one is only ever an argument (a width, a skip) or after \setlength and
// the like, never typeset (TeX stops with "You can't use \dimen in horizontal mode"). One met in the text is a command's
// argument the preview didn't read (\resizebox{\textwidth}{!}, subfigure's width): that command is said; the length
// itself shows nothing and says nothing (in an arXiv sample, it was a second problem for the same cause in 36% of papers)
const LENGTHS = new Set(["textwidth", "linewidth", "columnwidth", "textheight", "hsize", "vsize", "baselineskip", "parindent", "parskip",
  "tabcolsep", "arraycolsep", "arrayrulewidth", "doublerulesep", "fboxsep", "fboxrule", "columnsep", "columnseprule", "marginparwidth", "marginparsep",
  "paperwidth", "paperheight", "oddsidemargin", "evensidemargin", "topmargin", "headheight", "headsep", "footskip", "topskip", "lineskip",
  "itemsep", "parsep", "topsep", "partopsep", "labelwidth", "labelsep", "leftmargin", "rightmargin", "itemindent", "listparindent",
  "abovedisplayskip", "belowdisplayskip", "abovedisplayshortskip", "belowdisplayshortskip", "abovecaptionskip", "belowcaptionskip",
  "floatsep", "textfloatsep", "intextsep", "dbltextfloatsep", "dblfloatsep", "footnotesep", "emergencystretch", "unitlength",
  "jot", "medskipamount", "bigskipamount", "parfillskip", "lineskiplimit", "hoffset", "voffset", "maxdepth", "marginparpush",
  "mathsurround", "nulldelimiterspace", "scriptspace", "delimitershortfall", "headwidth", "tabbingsep", "multicolsep"]);
// (a \dimexpr or \glueexpr's nesting in an assignment, its parentheses and the expressions inside it together: past
//  this, the assignment isn't read (the text after the register shows) and that is said)
export const EXPR_DEPTH = 32;
// (those of them that are glue, TeX's \skip registers and LaTeX's \newskip and \newlength ones, so an assignment to one
//  reads "plus" and "minus" parts; the rest are \dimen's, and \textwidth=300pt Plus 1pt shows "Plus 1pt", as in TeX)
const SKIPS = new Set(["baselineskip", "parskip", "lineskip", "topskip", "parfillskip", "abovedisplayskip", "belowdisplayskip",
  "abovedisplayshortskip", "belowdisplayshortskip", "abovecaptionskip", "belowcaptionskip", "topsep", "partopsep", "itemsep", "parsep",
  "floatsep", "textfloatsep", "intextsep", "dblfloatsep", "dbltextfloatsep", "medskipamount", "bigskipamount", "multicolsep", "headwidth"]);
// commands whose arguments are consumed silently: name -> [optional count, mandatory count]
// (saved boxes: their copies, all \usebox's together, at most BOX_MAX: each copy's HTML characters, and BOX_KEY for each
//  of its SageTeX items, which a box with no HTML still copies (the correctness review, BOX653-EXPAND-1's residual))
// (a \nameref's title as text: at most NAME_MAX characters each, NAME_TOTAL for all the \nameref's of a document
//  together, and titles naming titles at most NAME_DEPTH deep (the correctness review, REF682-EXPAND-1))
export const NAME_MAX = 4096, NAME_TOTAL = 1 << 20, NAME_DEPTH = 64;
// (the distinct keys a document's citations name, kept for its .bib's .bbl: a bound on what is kept, not on the document)
export const CITE_KEYS = 4096;
export const BOX_MAX = 1 << 20, BOX_KEY = 16;
export const boxCost = (b) => b.h.length + BOX_KEY * b.keys.length;
export const fitsBoxes = (used, add) => used + add <= BOX_MAX;
// (cleveref's names, singular and plural, and \Cref's for its abbreviated ones)
const CREF = { section: ["section", "sections"], subsection: ["section", "sections"], subsubsection: ["section", "sections"], chapter: ["chapter", "chapters"],
  equation: ["eq.", "eqs."], figure: ["fig.", "figs."], table: ["table", "tables"], item: ["item", "items"], footnote: ["footnote", "footnotes"] };
const CREF_CAP = { "eq.": "Equation", "eqs.": "Equations", "fig.": "Figure", "figs.": "Figures" };
const GOBBLE = { index: [0, 1], glossary: [0, 1], addcontentsline: [0, 3], markboth: [0, 2], markright: [0, 1], pagestyle: [0, 1], thispagestyle: [0, 1],
  pagenumbering: [0, 1], hypersetup: [0, 1], lstset: [0, 1], bibliographystyle: [0, 1], addtolength: [0, 2], settowidth: [0, 2],
  settoheight: [0, 2], settodepth: [0, 2], newlength: [0, 1], hyphenation: [0, 1], graphicspath: [0, 1], DeclareGraphicsExtensions: [0, 1],
  DeclareGraphicsRule: [0, 4], lstdefinelanguage: [1, 1], lstdefinestyle: [0, 2], geometry: [0, 1], usetikzlibrary: [0, 1], pgfplotsset: [0, 1],
  sisetup: [0, 1], captionsetup: [1, 1], setlist: [1, 1], newgeometry: [0, 1], titleformat: [1, 5], titlespacing: [0, 4], fancyhead: [1, 1], fancyfoot: [1, 1],
  fancyhf: [0, 1], linespread: [0, 1], setstretch: [0, 1], enlargethispage: [0, 1], includeonly: [0, 1], newsavebox: [0, 1], allowdisplaybreaks: [1, 0], restylefloat: [0, 1],
  floatstyle: [0, 1], newfloat: [1, 3], floatname: [0, 2], DeclareUnicodeCharacter: [0, 2], colorlet: [0, 2], pdfbookmark: [1, 2],
  bookmark: [1, 1], urlstyle: [0, 1], newtheoremstyle: [0, 9], crefname: [0, 3], Crefname: [0, 3], includepdf: [1, 1], printbibliography: [1, 0], addbibresource: [1, 1],
  usetheme: [1, 1], usecolortheme: [1, 1], usefonttheme: [1, 1], useinnertheme: [1, 1], useoutertheme: [1, 1], setbeamertemplate: [0, 2],
  setbeamercolor: [0, 2], setbeamerfont: [0, 2], setbeamersize: [0, 1], setbeamercovered: [0, 1], titlegraphic: [0, 1], logo: [0, 1],
  AtBeginSection: [1, 1], AtBeginSubsection: [1, 1], beamertemplatenavigationsymbolsempty: [0, 0] };

// (LaTeX's footnote symbols, \fnsymbol's order: \thanks marks)
const FNSYM = ["\u2217", "\u2020", "\u2021", "\u00a7", "\u00b6", "\u2016", "\u2217\u2217", "\u2020\u2020", "\u2021\u2021"];
const fnsym = (k) => (k ? FNSYM[k - 1] ?? String(k) : "");

// (the classes whose \maketitle leaves \thanks as it is)
const LATE_THANKS = /^(memoir|scr|llncs|acmart|paper|beamer|revtex|aastex|elsarticle)/;
// (a title's fields, in the order their notes are listed; other: one not read here (authblk's \affil, KOMA's \subject))
const FIELDS = ["title", "subtitle", "author", "institute", "date", "other"];
// (the classes whose title notes are numbered with the footnotes)
const NUM_NOTES = /^(beamer$|tufte-)/;
class Renderer {
  constructor(opts) {
    this.opts = opts || {};
    this.images = this.opts.images || {}; this.imageRefs = new Set(); this.inputMisses = [];
    this.cls = "article"; this.book = false; this.clsOpt = ""; this.twocol = undefined; this.col = 1; this.nat = null;
    // (amsthm, the package or an AMS class: its theorem heads end with a period, "Claim 1."; LaTeX's own don't, "Claim 1")
    this.amsthm = false;
    // (the document's own formats, \thesection's, \labelenumi's, by name, as the machine marks them where they're defined
    //  and where a group's end gives the one before back (TeX's scoping, the machine's); null for one this can't read or
    //  LaTeX's own, LaTeX's used then)
    this.fmt = {};
    // (the packages and class the document loads, "pkg:x" and "cls:x": a chunk draws its package's commands only where
    //  loaded() says so, the machine's packageCommands rule on the renderer's side)
    this.loads = new Set();
    // (frames: a beamer document's frames, in order {n, title, at}; problems: what the preview can't show or found wrong,
    //  each {kind, name, at} with at the source offset of the nearest node before it, or -1: `sagebrush latex check`)
    this.frameList = []; this.problems = []; this.lastPos = -1; this.lastFile = null; this.ov = null;
    this.ctr = { part: 0, chapter: 0, section: 0, subsection: 0, subsubsection: 0, paragraph: 0, subparagraph: 0, equation: 0, figure: 0, table: 0, footnote: 0 };
    this.appendix = false;
    this.thmCtr = {}; this.thms = {}; this.thmStyle = "plain"; this.eqWithin = null;
    this.labels = new Map(); this.target = { text: "", id: "", kind: "" };
    this.refs = []; this.toc = []; this.fnotes = []; this.bib = new Map(); this.bibN = 0;
    this.meta = { title: null, author: null, date: null, thanks: [], tf: {} }; this.loose = []; this.titles = [];
    // (the SageTeX items in each title field, shown where \\maketitle or \\titlepage prints it: run, sageField)
    this.metaSage = { title: [], subtitle: [], author: [], date: [], institute: [], thanks: [] }; this.sageField = null;
    this.macros = { "\\varheartsuit": "\\heartsuit", "\\vardiamondsuit": "\\diamondsuit" }; this.macroSig = ""; this.colors = {};
    this.boxes = new Map(); this.boxUsed = 0;   // (saved boxes: \sbox, \savebox, lrbox; shown by \usebox, BOX_MAX for the copies)
    this.pkgSaid = new Set(); this.pre = [];
    this.unknown = new Map(); this.stats = { katexErrors: 0, katexErrorSamples: [], katexWarnings: 0, unknownCommands: 0 };
    this.idn = 0; this.lists = []; this.unitlength = 1; // pt
    this.secnumdepth = 3;
  }
  nid(p) { return p + "-" + (++this.idn); }
  // (a target: every one written, the page keeping the first of each name that is shown (render, below), so one in a
  //  saved box never used takes no name)
  htTarget(name) { return '<span id="' + htId(name) + '"></span>'; }
  setTarget(text, id, kind) { this.target = { text: String(text), id, kind }; }
  // (\refstepcounter of a counter of the document's own: a \label after it is that counter's, its \the as LaTeX prints it;
  //  local, as LaTeX's \@currentlabel is, so a group or an environment ending gives the label before it back)
  counterTarget(n) { this.setTarget(this.counterText(n.num), "", n.name); this.target.local = true; }
  // (a counter's \the from the machine: each format's mark filled, its value the machine's or, named with @, the
  //  renderer's own (an item's, a figure's, an equation's))
  counterText(t) {
    const own = (c) => { const d = { enumi: 1, enumii: 2, enumiii: 3, enumiv: 4 }[c]; return d ? this.lists.filter((x) => x.kind === "enum")[d - 1]?.n ?? 0 : this.ctr[c] ?? 0; };
    return t.replace(/\u0001(\w+):(-?\d+|@\w+)\u0002/g, (m, f, v) => { const k = v[0] === "@" ? own(v.slice(1)) : +v; return k < 0 && f !== "arabic" ? "" : labelFill("\\" + f + "*", k); });
  }
  // (a group's end: LaTeX's \@currentlabel, and cleveref's type with it, are local, so the text a \label takes is the one
  //  before the group (a \label after a display, a list, a figure or a closed group refers to the section around it);
  //  hyperref's \@currentHref is global, so the link and \autoref's type stay the last ones set (#18285))
  groupTarget(before) {
    const t = this.target;
    if (t === before) return;
    if (t.local) { this.target = before; return; }
    if (t.text !== before.text || (t.ckind ?? t.kind) !== (before.ckind ?? before.kind)) this.target = Object.assign({}, t, { text: before.text, ckind: before.ckind ?? before.kind });
  }
  // (a label: the current target, and the current label name, \nameref's: the last section's or caption's title)
  label(key) { if (!this.labels.has(key)) this.labels.set(key, Object.assign({ name: this.labelName ?? "" }, this.target)); }
  refPh(n) { this.refs.push(n); return "\u0001R" + (this.refs.length - 1) + "\u0002"; }
  unk(name, flow, st) {
    if (BEAMER_CMDS.has(name)) this.needBeamer = true;
    // (in the preamble, a command the preview doesn't know draws nothing and isn't said, unless check finds it misspelt:
    //  packages.ts classify, "Undefined control sequence")
    if (this.inPreamble) { this.prePush({ kind: "precommand", name, ...this.where() }); return; }
    this.stats.unknownCommands++; this.unknown.set(name, (this.unknown.get(name) || 0) + 1);
    this.problem("command", name);
    flow.html('<span class="unk" title="not supported in this prototype">\\' + esc(name) + "</span>", st);
  }

  // (where a problem is: the main file's offset, and, inside an \input file, that file and its line)
  where() { return this.lastFile ? { at: this.lastPos, file: this.lastFile.file, fline: this.lastFile.line } : { at: this.lastPos }; }
  // (what only check's names can make exact: preamble commands and packages, apart, so that a long preamble never
  //  takes the body's 500 problems; at most 200)
  prePush(p) { if (this.pre.length < 200) this.pre.push(p); }
  // (at most 500 problems, and apart from them at most 500 mathcommand warnings, so those never crowd out an error)
  problem(kind, name, w = this.where()) {
    if (this.inPreamble) return;
    const mc = kind === "mathcommand", n = this.nMathCmd || 0;
    if (mc ? n >= 500 : this.problems.length - n >= 500) return;
    if (mc) this.nMathCmd = n + 1;
    this.problems.push({ kind, name: String(name), ...w });
  }

  // ---- argument readers over a sibling list
  isSp(n) { return n && n.t === "x" && !isCs(n.v) && catOf(n.v) === CAT.SPACE; }
  isChar(n, code) { return n && n.t === "x" && !isCs(n.v) && codeOf(n.v) === code && catOf(n.v) !== CAT.SPACE; }
  csName(n) { return n && n.t === "x" && isCs(n.v) ? this.I.name(n.v) : null; }
  arg(nodes, i) {        // -> [kids, newIndex]: the next mandatory argument after position i
    let j = i + 1; while (j < nodes.length && this.isSp(nodes[j])) j++;
    if (j >= nodes.length) return [[], i];
    const n = nodes[j];
    if (n.t === "g") return [n.kids, j];
    return [[n], j];
  }
  // a beamer overlay specification <..> right after i (spaces skipped): its last index, else i (all steps are shown)
  spec(nodes, i) {
    let j = i + 1; while (j < nodes.length && this.isSp(nodes[j])) j++;
    if (!this.isChar(nodes[j], 60)) return i;
    for (let k = j + 1; k < nodes.length && k < j + 40; k++) { if (this.isChar(nodes[k], 62)) return k; if (nodes[k].t !== "x") return i; }
    return i;
  }
  opt(nodes, i) {        // -> [kids|null, newIndex]: a [..] optional argument right after i (spaces skipped)
    let j = i + 1; while (j < nodes.length && this.isSp(nodes[j])) j++;
    if (!this.isChar(nodes[j], 91)) return [null, i];
    const out = []; let d = 0;
    for (let k = j + 1; k < nodes.length; k++) {
      const n = nodes[k];
      if (this.isChar(n, 91)) d++;
      else if (this.isChar(n, 93)) { if (d === 0) return [out, k]; d--; }
      out.push(n);
    }
    return [null, i];
  }
  star(nodes, i) { if (this.isChar(nodes[i + 1], 42)) return [true, i + 1]; return [false, i]; }
  str(nodes) {           // plain text of a node list (for names, urls, dimensions)
    let s = "";
    for (const n of nodes) {
      if (n.t === "x") { if (isCs(n.v)) { const nm = this.I.name(n.v); s += nm === "sb@zpt" ? "pt" : nm.startsWith("\u0001") ? nm.slice(1) : "\\" + nm + (/^[A-Za-z@]+$/.test(nm) ? " " : ""); } else s += String.fromCodePoint(codeOf(n.v)); }
      else if (n.t === "g") s += "{" + this.str(n.kids) + "}";
      else if (n.t === "v") s += n.text;
    }
    return s;
  }
  // (a picture's source for tikz.mjs: as str, with its environments kept, so it can name what it doesn't draw: axis, ...)
  tikzStr(nodes) {
    let s = "";
    for (const n of nodes) {
      if (n.t === "e") s += "\\begin{" + n.env + "}" + this.tikzStr(n.kids) + "\\end{" + n.env + "}";
      else if (n.t === "g") s += "{" + this.tikzStr(n.kids) + "}";
      else s += this.str([n]);
    }
    return s;
  }
  inline(nodes, ctx) { const f = new Flow(true); this.walk(nodes, Object.assign({}, ctx, { st: Object.assign({}, ctx.st) }), f); return f.inlineHtml(); }

  // ---- math source from nodes (expanded tokens back to TeX for KaTeX)
  // (a formula is a group: a \refstepcounter's target set in it ends with it)
  mathStr(nodes, row) {
    if (this.inMathStr) return this.mathStr1(nodes, row);
    const t0 = this.target; this.inMathStr = true;
    try { return this.mathStr1(nodes, row); } finally { this.inMathStr = false; this.groupTarget(t0); }
  }
  mathStr1(nodes, row) {
    let s = "";
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      // (the line a token is on: its line's marker, or the formula's start; each control sequence's first, so a
      //  mathcommand warning is at the line of the command itself (mCur, mCs: read and cleared by math, cleared by walk))
      if (n.p !== undefined || n.fp !== undefined) {
        const c = (this.mCur ??= { at: this.lastPos, file: this.lastFile });
        if (n.p !== undefined) c.at = n.p;
        if (n.fp !== undefined) c.file = n.fp;
      }
      switch (n.t) {
        case "x":
          if (isCs(n.v)) {
            const nm = this.I.name(n.v);
            const cs = (this.mCs ??= new Map()), c = this.mCur;
            if (!cs.has(nm)) cs.set(nm, c ? (c.file ? { at: c.at, file: c.file.file, fline: c.file.line } : { at: c.at }) : null);
            if (nm.startsWith("\u0001")) { s += nm.slice(1); break; }
            if (nm === "nonumber" || nm === "notag") { if (row) row.nonum = true; break; }
            if (nm === "tag" && row) row.tag = true;
            if (nm === "par") break;
            if (nm === "\r" || nm === "\t") { s += "\\ "; break; }   // (\<return>, \<tab>: control spaces, as in text)
            if (this.opCites && Object.hasOwn(this.opCites, nm)) for (const k of this.opCites[nm]) this.cited(null, k);
            s += "\\" + nm + (/^[A-Za-z@]+$/.test(nm) ? " " : "");
          } else {
            const c = catOf(n.v), k = codeOf(n.v);
            if (c === CAT.SPACE) s += " "; else if (c === CAT.PARAM) s += "\\#"; else s += String.fromCodePoint(k);
          }
          break;
        case "g": s += "{" + this.mathStr(n.kids, row) + "}"; break;
        case "e": {
          if (KATEX_ENVS.has(n.env)) { s += "\\begin{" + n.env + "}" + this.mathStr(n.kids, row) + "\\end{" + n.env + "}"; break; }
          // (an environment from a package the preview doesn't draw, psmatrix's or tikzcd's (not one the document defines
          //  under that name): a mark in the formula's source, so that the formula it is in becomes its placeholder,
          //  math() below, and no other)
          if (!n.user && Object.hasOwn(ENV_PACKAGE, n.env)) { s += "\ue000" + n.env + "\ue001"; break; }
          // (a TikZ picture inside math, an equation's or a gather*'s: not drawn there yet. A mark in the formula where it
          //  stands, the rest of the formula drawn, and check's problem at the picture's own line (an \input file's too),
          //  never its paths as red unknown commands. Its contents are still read for what they do elsewhere, as TeX
          //  typesets them: a \label, a \cite, a SageTeX item, a picture nested in it (its own mark and problem); only
          //  their output is left out)
          if (!n.user && n.env === "tikzpicture") {
            const c = { ...(this.mCur ?? { at: this.lastPos, file: this.lastFile }) }, m = firstMark(n.kids);
            if (m?.p !== undefined) c.at = m.p;
            if (m?.fp !== undefined) c.file = m.fp;
            this.problem("not-rendered", "tikzpicture inside math", c.file ? { at: c.at, file: c.file.file, fline: c.file.line } : { at: c.at });
            const cur = this.mCur && { ...this.mCur }, cs = this.mCs && new Map(this.mCs);
            this.mathStr(n.kids, null);
            this.mCur = cur; this.mCs = cs;
            s += "\\text{[tikzpicture]}"; break;
          }
          let kids = n.kids;
          if (n.env === "minipage") { let j = -1; for (let q = 0; q < 3; q++) [, j] = this.opt(kids, j); [, j] = this.arg(kids, j); kids = kids.slice(j + 1); }
          s += "\\text{" + this.mathStr(kids, row).replace(/\\par\b/g, " ") + "}"; break;
        }
        case "s": s += this.mathStr(n.kids, row); break;
        case "v": s += "\\texttt{" + n.text.replace(/[\\{}$&#^_%~]/g, (c) => "\\" + (c === "\\" ? "backslash " : c === "~" ? "textasciitilde " : c === "^" ? "textasciicircum " : c)) + "}"; break;
        case "K": this.counterTarget(n); break;
        case "L": this.label(n.key); break;
        // (a reference's text as text; a \tag's own TeX, which mathRef marks, kept as written (\tag{$H_0$}: H with its subscript))
        case "R": { this.cited(n); s += "\\text{" + this.mathRef(n).split(TAG_TEX).map((x, k) => (k % 2 ? x : texText(x))).join("") + "}"; break; }
        case "S": {
          const st = stateOf(this.sageStates, n.n, n.it, this.opts.run);
          this.sageSeen(n.n); this.magmaUsed(n.it);
          if (st.s === "error" || st.s === "blocked") this.mathFails.push({ st, n: n.n + 1 });
          else if (st.s === "stale" && n.it.mode === "sage") this.mathStale ||= staleTitle(st);
          s += mathPart(st, n.it); break;
        }
        default: break;
      }
      if (s.length > 200000) break;
    }
    return s;
  }
  math(src, display) {
    // (amsthm's \qedhere: in a proof, the end-of-proof symbol here, and not again at the proof's end. In a display, KaTeX's
    //  \tag* where it stands, so the symbol is at the right of the very row it is in (an align*'s first, or last, as
    //  amsthm places it); in a display already numbered or tagged, which can't take a second tag, the symbol stays at the
    //  proof's end and check says so. After a formula in the text: after it. Outside a proof: nothing. KaTeX never sees
    //  \qedhere itself)
    let after = "";
    if (src.includes("qedhere") && /\\qedhere(?![A-Za-z@])/.test(src)) {
      const re = /\\qedhere(?![A-Za-z@])/g;
      if (!this.qed || this.qed.here) src = src.replace(re, "");
      else if (!display) { src = src.replace(re, ""); this.qed.here = true; after = this.qed.symbol; }
      else if (/\\(tag|notag|nonumber)(?![A-Za-z@])/.test(src)) { src = src.replace(re, ""); this.problem("not-rendered", "\\qedhere in a numbered display (the end-of-proof symbol is at the proof's end)"); }
      else { let first = true; src = src.replace(re, () => (first ? ((first = false), "\\tag*{$" + this.qed.math + "$}") : "")); this.qed.here = true; }
    }
    if (after) return this.math(src, display) + after;
    // (an environment KaTeX doesn't have, psmatrix's or tikzcd's in \[...\]: a placeholder naming it and its package,
    //  and check's problem, not KaTeX's red source)
    const ue = src.includes("\ue000") ? /\ue000([^\ue001]*)\ue001/.exec(src) : null;
    if (ue) { this.mCur = this.mCs = null; return this.envPlaceholder(ue[1], display); }
    // (in the preamble the macros are still being made: the key from them as they are now, not the body's signature)
    const sig = this.inPreamble ? macroHash(Object.entries(this.macros).map(([k, v]) => k + "=" + v).join(";")) : this.macroSig;
    const { html: h, undef } = texMath(src, display, this.macros, sig, this.stats);
    const cs = this.mCs, end = this.mCur; this.mCur = this.mCs = null;
    if (h.includes(KATEX_ERROR)) this.problem("math", String(src).slice(0, 120));
    // (each control sequence KaTeX doesn't know: shown in red, and said as text mode says one, at its own line; a typo
    //  to pdfLaTeX, or a command the preview doesn't have, so a warning; a character that doesn't show, as U+hex)
    else for (const u of undef) this.problem("mathcommand", u.slice(1).replace(/[^\p{L}\p{N}\p{P}\p{S}]/gu, (c) => "U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")),
      cs?.get(u.slice(1)) ?? undefined);
    // (what follows a formula over several lines is on its last line: #13637)
    if (end) { this.lastPos = end.at; this.lastFile = end.file; }
    // (a region holding a stale \sage value: the whole of it marked stale, as one value can't be marked inside KaTeX)
    const marked = this.mathStale ? '<span class="sagestale" title="' + esc(this.mathStale) + '">' + h + "</span>" : h;
    this.mathStale = false;
    if (!this.mathFails.length) return marked;
    const f = this.mathFails; this.mathFails = [];
    return marked + mathFailHtml(f, esc);
  }

  // (an environment the preview doesn't draw: a compact box naming it and the package it comes from, linked to check's
  //  problem by its title; in a display, a block)
  envPlaceholder(env, display) {
    const pkg = Object.hasOwn(ENV_PACKAGE, env) ? ENV_PACKAGE[env] : null;
    const what = env + (pkg ? " (" + pkg + ")" : "");
    this.problem("not-rendered", what);
    const tag = display ? "div" : "span";
    return "<" + tag + ' class="placeholder" title="' + esc(what) + ' is not drawn by the preview">[' + esc(what) + ": not drawn by the preview]</" + tag + ">";
  }

  // ---- the walk
  // (each walk is a group in TeX's sense, an argument, a cell, an environment, the body: a \refstepcounter's target set
  //  in it ends with it)
  walk(nodes, ctx, flow) {
    const t0 = this.target;
    try { this.walk1(nodes, ctx, flow); } finally { this.groupTarget(t0); }
  }
  loaded(kind, name) { return this.loads.has(kind + ":" + name); }
  // (each environment ended by another's \end, or by \end{document}, in the body: said where the \end is, with its
  //  \begin's line, the "bpos" marker's (moved with the text when a run reuses it). Found before the walk, in reading
  //  order, so one inside an environment the walk draws from its source (equation, picture) is said too)
  envEnds(nodes) {
    let at = this.lastPos, file = this.lastFile;
    const go = (list) => {
      for (const n of list) {
        if (n.p !== undefined) at = n.p;
        if (n.fp !== undefined) file = n.fp;
        if (n.t === "err" && n.code === "envend") {
          if (this.problems.length - (this.nMathCmd || 0) >= 500) return;
          this.problems.push({ kind: "envend", name: String(n.name), end: String(n.text), ...(n.bm && typeof n.bm.at === "number" ? { bl: n.bm.at } : {}),
            ...(file ? { at, file: file.file, fline: file.line } : { at }) });
        }
        if (Array.isArray(n.kids)) go(n.kids);
      }
    };
    go(nodes);
  }
  walk1(nodes, ctx, flow) {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      this.mCur = this.mCs = null;
      if (n.p !== undefined) { this.lastPos = n.p; if (!flow.inline) flow.pos = n.p; }
      if (n.fp !== undefined) this.lastFile = n.fp;
      switch (n.t) {
        case "x": {
          const j = this.tok(nodes, i, ctx, flow);
          // (what it read went on to a later line, a formula's closing $ on the next one: what follows is there)
          for (let k = i + 1; k <= j && k < nodes.length; k++) { const x = nodes[k]; if (x.p !== undefined) this.lastPos = x.p; if (x.fp !== undefined) this.lastFile = x.fp; }
          i = j; break;
        }
        case "g": { const t0 = this.target; this.walk(n.kids, Object.assign({}, ctx, { st: Object.assign({}, ctx.st) }), flow); this.groupTarget(t0); break; }
        case "fmt": this.fmt = Object.assign({}, this.fmt, { [n.name]: n.tpl }); break;
        case "amsthm": this.amsthm = true; break;
        case "K": this.counterTarget(n); break;
        case "C+": if (Object.hasOwn(this.ctr, n.name)) this.ctr[n.name] = step(this.ctr[n.name]); break;
        case "e": {
          const t0e = this.target;
          try { this.env(n, ctx, flow); } catch (err) { this.stats.renderErrors = (this.stats.renderErrors || 0) + 1; flow.block('<div class="placeholder">[could not render this ' + esc(n.env) + " environment: " + esc(String((err && err.message) || err).slice(0, 120)) + "]</div>"); }
          this.groupTarget(t0e);
          break;
        }
        case "s": this.sec(n, ctx, flow); break;
        case "v": flow.html('<code class="verb">' + esc(n.text) + "</code>", ctx.st); break;
        // (a counter set or added to (\setcounter, \addtocounter): the renderer's own numbering follows it; enumi..enumiv,
        //  the enclosing enumerate of that depth)
        case "C": {
          if (Object.hasOwn(this.ctr, n.name)) this.ctr[n.name] = n.v;
          if (n.add !== undefined && this.thms.theorem) this.thmCtr.theorem = (n.add ? this.thmCtr.theorem || 0 : 0) + n.v;
          // (secnumdepth: which levels are numbered, as in LaTeX: 0 none below chapter, 4 and 5 \paragraph and \subparagraph)
          if (n.name === "secnumdepth") this.secnumdepth = n.v;
          const d = { enumi: 1, enumii: 2, enumiii: 3, enumiv: 4 }[n.name], L = d && this.lists.filter((x) => x.kind === "enum")[d - 1];
          if (L) L.n = n.v;
          break;
        }
        case "V":
          if (n.it) { this.sageSeen(n.n); this.magmaUsed(n.it, n.env); flow.block(blockHtml(stateOf(this.sageStates, n.n, n.it, this.opts.run), n.it, esc, n.n + 1)); break; }
          if (UNSUPPORTED_ENVS.has(n.env)) { flow.block('<pre class="verbatim code">' + esc(n.text) + '</pre><div class="sagestate"><span class="sagechip s-notrun">' + esc(n.env) + " is not supported in this preview: not run</span></div>"); break; }
          if (n.env !== "comment" && !n.env.startsWith("filecontents")) flow.block('<pre class="verbatim' + (n.env === "lstlisting" || n.env === "minted" ? " code" : "") + '">' + esc(n.text) + "</pre>"); break;
        case "L": if (!this.ov || this.overlayLabel(n.spec, ctx)) this.label(n.key); break;
        case "R": this.cited(n); flow.html(this.refPh(n), ctx.st); break;
        case "S": this.sageSeen(n.n); this.magmaUsed(n.it); flow.html(inlineHtml(stateOf(this.sageStates, n.n, n.it, this.opts.run), n.it, esc, (l) => this.math(l, false), n.n + 1), ctx.st); break;
        case "own": this.problem("own", n.name); break;
        case "U": flow.html('<span class="sagechip s-notrun">' + esc(n.msg ?? "\\" + n.name + " is not supported in this preview: not run") + "</span>", ctx.st); break;
        case "Z": Z?.on(n.on); break;
        case "err":
          // (an \input or \include not read: its name and why, never silent; in the preamble too, listed for the page's note)
          if (n.code === "input") {
            if (this.problems.length - (this.nMathCmd || 0) < 500) this.problems.push({ kind: "input", name: String(n.name), ...this.where(), why: String(n.text || "") });
            if (this.inPreamble) { if (this.inputMisses.length < 50) this.inputMisses.push({ name: String(n.name), why: String(n.text || "") }); }
            else flow.html('<span class="unk errchip" title="\\input or \\include: the file is not in the preview">[input: ' + esc(n.name) + ": " + esc(n.text || "not found") + "]</span>", ctx.st);
            break;
          }
          // (an environment ended by another's \end: said before the walk, envEnds below)
          if (n.code === "envend") break;
          // (a \documentclass whose class is neither TeX Live's nor a file beside the .tex: said, in the preamble too)
          if (n.code === "class") { if (this.problems.length < 500) this.problems.push({ kind: "class", name: String(n.name), ...this.where(), why: String(n.text || "") }); break; }
          // The preamble discards text, including the error chip. Keep a package command's collision.
          if (this.inPreamble && n.code === "already-defined" && algorithms?.ownsCommand(this, n.name)) {
            this.prePush({ kind: "redefined", name: n.name, ...this.where() }); break;
          }
          // (a half-typed argument: what was read, then a note; LaTeX would say "Paragraph ended before \x was complete")
          this.problem(n.code === "runaway" ? "runaway" : "redefined", n.name);
          if (n.code === "runaway") { const tx = String(n.text || "").replace(/\s+$/, ""); flow.html('<span class="unk errchip" title="LaTeX: Paragraph ended before \\' + esc(n.name) + ' was complete">\\' + esc(n.name) + esc(tx.length > 40 ? tx.slice(0, 40) + "…" : tx) + " not finished</span>", ctx.st); break; }
          flow.html('<span class="unk errchip" title="LaTeX would stop here">\\newcommand: \\' + esc(n.name) + " is already defined</span>", ctx.st); break;
        // (natbib's options: numbers (its entries numbered, whatever label BibTeX gave), sort and compress (a citation's
        //  numbers in order, and a run of three or more as a range))
        case "geom": (this.geom ??= []).push(String(n.opt || "")); break;
        // (and, for its author-year citations: super (numbers, superscript: not author-year), square, curly or angle
        //  brackets instead of round, comma instead of colon (";") between citations, longnamesfirst (a key's first
        //  citation with every author))
        case "natbib": if (natbib) this.natOpts(n.opt); else this.needNatbib = true; break;
        // (a package the preview neither draws nor ignores: a "package" problem at its \usepackage, preamble or not,
        //  made exact by check (packages.ts classify): not found, or not supported yet)
        //  (a harmless one: "quietpackage", never said, so that check knows a command may be its)
        //  (one beside the .tex, or not yet looked for by the host: "quietpackage" too: the document's own, or maybe)
        case "pkg": if (n.names.includes("amsthm")) this.amsthm = true;
          for (const name of n.names) { this.loads.add("pkg:" + name); for (const p of impliedBy("pkg", name)) this.loads.add("pkg:" + p); }
          for (const name of n.names) if ((needsSaying(name) || HARMLESS.has(name)) && !this.pkgSaid.has(name)) {
          if (/^(algorithm|algorithmic|algpseudocode)$/.test(name) && this.loaded("pkg", name) && !Object.hasOwn(n.where, name)) {
            if (!algorithms) this.needAlgorithms = true;
            else if (algorithms.declare(this, name)) { this.pkgSaid.add(name); continue; }
          }
          // (own: the document's own code, a style beside it, or maybe: it may define anything, LaTeX's names too)
          this.pkgSaid.add(name); this.prePush({ kind: needsSaying(name) && !Object.hasOwn(n.where, name) ? "package" : "quietpackage", name, ...(Object.hasOwn(n.where, name) ? { own: true } : {}), ...this.where() });
        } break;
        // (a class other than the standard ones (a conference's, KOMA's): it may define commands near LaTeX's, packages.mjs)
        case "cls": if (!STANDARD_CLASSES.has(n.cls)) this.prePush({ kind: "quietpackage", name: n.cls + ".cls", own: true, ...this.where() });
          if (FM_CLASS.test(n.cls)) { if (frontmatter) this.fm = this.fmKind(n.cls); else this.needFrontmatter = true; }
          this.loads.add("cls:" + n.cls); for (const p of impliedBy("cls", n.cls, typeof n.opt === "string" ? n.opt : "")) this.loads.add("pkg:" + p); this.cls = n.cls; this.clsOpt = typeof n.opt === "string" ? n.opt : ""; this.book = /^(book|report|memoir|scrbook|scrreprt)$/.test(n.cls); this.secnumdepth = depthOf(n.cls);
          // (classes that load amsthm themselves, as pdflatex's theorem heads show ("Claim 1."): the AMS classes, acmart,
          //  elsarticle, and beamer unless [noamsthm]; revtex4-2 and llncs don't ("Claim 1"))
          if (/^(ams(art|book|proc)|acmart|elsarticle)$/.test(n.cls) || (n.cls === "beamer" && !/(^|,)\s*noamsthm\s*(,|$)/.test(this.clsOpt))) this.amsthm = true;
          if (beamer && this.cls === "beamer") this.beamerTheorems();
          break;
        default: break;
      }
    }
  }
  // collect math between delimiters at this sibling level; returns [nodes, endIndex]
  until(nodes, i, pred) { const out = []; let j = i + 1; for (; j < nodes.length; j++) { if (pred(nodes[j], j)) return [out, j]; out.push(nodes[j]); } return [out, j - 1]; }
  tok(nodes, i, ctx, flow) {
    const n = nodes[i], st = ctx.st;
    if (!isCs(n.v)) {
      const c = catOf(n.v), k = codeOf(n.v);
      if (c === CAT.SPACE) { flow.space(st); return i; }
      if (c === CAT.MATH) {
        const display = this.isMathTok(nodes[i + 1]);
        if (display) {
          const r = this.mathUntil(nodes, i + 1, (x, jj) => this.isMathTok(x) && this.isMathTok(nodes[jj + 1]));
          if (!r.closed) { this.unclosedMath("$$", r.m, true, flow, ctx); return r.j; }
          this.displayMath(this.mathStr(r.m), flow, ctx);
          return Math.min(nodes.length - 1, r.j + 1);
        }
        const r = this.mathUntil(nodes, i, (x) => this.isMathTok(x));
        if (!r.closed) { this.unclosedMath("$", r.m, false, flow, ctx); return r.j; }
        flow.html(this.math(this.mathStr(r.m), false), st);
        return r.j;
      }
      flow.text(String.fromCodePoint(k), st);
      return i;
    }
    const name = this.I.name(n.v);
    if (!this.draws(name)) { this.unk(name, flow, st); return i; }
    if (name.startsWith("\u0001")) { flow.text(name === "\u0001~" ? " " : name.slice(1), st); return i; }
    if (name === "par") { if (!flow.runs && flow.afterDisplay) flow.noindent = false; flow.afterDisplay = false; flow.par(); return i; }
    if (name === "[") { const r = this.mathUntil(nodes, i, (x) => this.csName(x) === "]"); if (!r.closed) this.unclosedMath("\\[", r.m, true, flow, ctx); else this.displayMath(this.mathStr(r.m), flow, ctx); return r.j; }
    if (name === "(") { const r = this.mathUntil(nodes, i, (x) => this.csName(x) === ")"); if (!r.closed) this.unclosedMath("\\(", r.m, false, flow, ctx); else flow.html(this.math(this.mathStr(r.m), false), st); return r.j; }
    if (Object.hasOwn(CMDS, name)) return CMDS[name].call(this, nodes, i, ctx, flow);
    if (Object.hasOwn(SIZES, name)) { st.size = SIZES[name]; return i; }
    if (Object.hasOwn(TEXT_SYMBOLS, name)) { flow.text(TEXT_SYMBOLS[name], st); return i; }
    // (a journal's abbreviation, under the class that defines it: mnras's or AASTeX's forms; elsewhere unknown, as in LaTeX)
    if (JOURNAL_NAMES.has(name) && journalFamily(this.cls)) { if (journals) flow.text(journals[journalFamily(this.cls)][name], st); else { this.needJournals = true; flow.text(name, st); } return i; }
    if (Object.hasOwn(ACCENTS, name)) {
      const [a, j] = this.arg(nodes, i);
      let base = this.str(a).replace(/^\{|\}$/g, "");
      if (base === "\\i " || base === "\\i") base = "ı"; if (base === "\\j " || base === "\\j") base = "ȷ";
      if (!base) { flow.text(Object.hasOwn(SPACING_ACCENTS, name) ? SPACING_ACCENTS[name] : "", st); return j; }
      flow.text((base + ACCENTS[name]).normalize("NFC"), st); return j;
    }
    if (LENGTHS.has(name)) return this.lengthAssign(nodes, i);
    if (NOOP.has(name)) return i;
    if (Object.hasOwn(GOBBLE, name)) { let j = i; const [no, nm] = GOBBLE[name]; [, j] = this.star(nodes, j); for (let k = 0; k < no; k++) [, j] = this.opt(nodes, j); for (let k = 0; k < nm; k++) [, j] = this.arg(nodes, j); return j; }
    if (Object.hasOwn(this.macros, "\\" + name)) { flow.html(this.math(this.mathStr([n]), false), st); return i; }
    this.unk(name, flow, st);
    // (\the\textwidth: the value the preview doesn't keep, \the said; the register is \the's, not an assignment, so the
    //  text after it, \the\textwidth 10pt B, stays)
    if (name === "the") { let k = i + 1; while (k < nodes.length && this.isSp(nodes[k])) k++; const r = nodes[k]; if (r && r.t === "x" && isCs(r.v) && LENGTHS.has(this.I.name(r.v))) return k; }
    return i;
  }
  // The text command capability shared by tok() and array templates. Delimiter closers are consumed
  // by their opening math command; \the's following length is consumed by tok's fallback below.
  draws(name) {
    return name.startsWith("\u0001") || ["par", "(", ")", "[", "]", "the"].includes(name)
      || Object.hasOwn(CMDS, name) || Object.hasOwn(SIZES, name) || Object.hasOwn(TEXT_SYMBOLS, name)
      || Object.hasOwn(ACCENTS, name) || NOOP.has(name) || LENGTHS.has(name) || (JOURNAL_NAMES.has(name) && !!journalFamily(this.cls))
      || Object.hasOwn(GOBBLE, name) || Object.hasOwn(this.macros, "\\" + name);
  }
  isMathTok(n) { return n && n.t === "x" && !isCs(n.v) && catOf(n.v) === CAT.MATH; }
  // math between delimiters at this sibling level, as TeX reads it: it can't go past a \par (a blank line) or the end
  // of the list; then it is unclosed ({closed: false}, j the node before the \par, which the walk then takes)
  mathUntil(nodes, i, pred) {
    const m = [];
    for (let j = i + 1; j < nodes.length; j++) {
      if (pred(nodes[j], j)) return { m, j, closed: true };
      if (this.csName(nodes[j]) === "par") return { m, j: j - 1, closed: false };
      m.push(nodes[j]);
    }
    return { m, j: nodes.length - 1, closed: false };
  }
  // an unclosed formula (being typed, say): what there is of it, and a note; the rest of the document renders as text
  unclosedMath(open, m, display, flow, ctx) {
    this.stats.unclosedMath = (this.stats.unclosedMath || 0) + 1;
    const src = this.mathStr(m);
    const h = (src.trim() ? this.math(src, display) : "") + '<span class="mathopen" title="Math can\'t continue past a blank line or the end of a group">' + esc(open) + " not closed</span>";
    if (!display) { flow.html(h, ctx.st); return; }
    flow.par();
    flow.block('<div class="dmath">' + h + "</div>");
    flow.noindent = true; flow.afterDisplay = true;
  }
  displayMath(src, flow, ctx, num) {
    flow.par();
    const tag = num ? "\\tag{" + num + "}" : "";
    flow.block('<div class="dmath"' + (this.target.id && num ? ' id="' + this.target.id + '"' : "") + ">" + this.math(src + tag, true) + "</div>");
    flow.noindent = true; flow.afterDisplay = true;
    void ctx;
  }
  eqNumber() {
    this.ctr.equation = step(this.ctr.equation);
    const pre = this.eqWithin === "section" ? this.numOf("section") + "." : this.book ? this.numOf("chapter") + "." : "";
    return pre + this.ctr.equation;
  }
  chapNum() { return this.appendix && this.book ? Alph(this.ctr.chapter) : String(this.ctr.chapter); }
  secNum(level) {
    const top = this.book ? 0 : 1;
    const parts = [];
    for (let l = top; l <= level; l++) {
      const v = this.ctr[["chapter", "section", "subsection", "subsubsection", "paragraph", "subparagraph"][l]];
      parts.push(l === top && this.appendix && this.cls !== "beamer" ? Alph(v) : String(v));
    }
    return parts.join(".");
  }

  // ---- sectioning, captions, footnotes
  sec(n, ctx, flow) {
    if (this.fm && this.fmSec(n, ctx, flow)) return;
    // (in a title's field a \footnote is a note of the title's, marked as \thanks's; not in the journal classes)
    if (n.cmd === "footnote" && (!this.inTF || n.short || this.fm)) return this.footnote(n, ctx, flow);
    if (n.cmd === "caption") return this.caption(n, ctx, flow);
    // (\thanks: its note with the first page's notes (titleNotes), marked (thanksOrder) in the order \maketitle prints
    //  them; unmarked in the AMS classes, as their output has it)
    // (given in the text after the title: LaTeX's own \maketitle, and most classes', has ended \thanks, so its words are
    //  text; tufte's is a note there; LATE_THANKS: the classes that keep it, for the next title)
    if (n.cmd === "thanks" && (this.titleOff() || (this.titleSeen && !this.inTF && !LATE_THANKS.test(this.cls) && !this.titling()))) {
      if (/^tufte-/.test(this.cls)) this.footnote({ ...n, cmd: "footnote" }, ctx, flow); else this.walk([{ t: "g", kids: n.kids }], ctx, flow);
      return;
    }
    // (outside the title's fields its mark is the next footnote's number, its note's the symbol of that number)
    if (n.cmd === "thanks" || n.cmd === "footnote") {
      const T = this.meta.thanks, k = T.push("") - 1, was = this.target; this.setTarget("\ufdd0" + k + "\ufdd0", "", "footnote");
      const [h, ks] = this.captured(() => this.inline(n.kids, ctx)), own = !/^(ams|acmart)/.test(this.cls);
      T[k] = h; this.metaSage.thanks[k] = ks; this.target = was;
      // (before the title in the preamble, or with KOMA's or authblk's fields, it is one of a field not read here)
      const other = own && !this.inTF && !this.titleSeen && (this.inPreamble || /^scr/.test(this.cls) || this.loaded("pkg", "authblk"));
      if (other) (this.meta.tf[/^scr/.test(this.cls) ? "other" : "institute"] ??= []).push(k);
      if (!this.inTF && !other) { if ((this.loose[k] = own ? ++this.ctr.footnote : 0)) flow.html("<sup>" + this.ctr.footnote + "</sup>", ctx.st); }
      else if (!this.ams()) flow.html("<sup>\ufdd0" + k + "\ufdd0</sup>", ctx.st);
      return;
    }
    const level = SEC_LEVEL[n.cmd], ams = this.ams() && n.runin === undefined;
    const names = ["chapter", "section", "subsection", "subsubsection", "paragraph", "subparagraph"];
    let num = "", numbered = false;
    if (n.cmd === "part") { if (!n.star) { this.ctr.part = step(this.ctr.part); num = roman(this.ctr.part).toUpperCase(); } }
    // (a heading \@startsection numbers by a counter of its own: that number, the renderer's counters untouched)
    else if (n.num !== undefined) num = this.counterText(n.num);
    // (a numbered heading only to secnumdepth, as LaTeX's \@sect: past it, its counter not stepped either, so a
    //  \paragraph before \setcounter{secnumdepth}{4} doesn't count for the one after)
    // (\@startsection's own level, when it gives one, the level numbering goes by: \@startsection{paragraph}{2} numbered
    //  at secnumdepth 3, as \paragraph's number 0.0.0.1)
    // Beamer counts even \section* and continues decimal section numbers in the appendix.
    // (book's \frontmatter and \backmatter: a chapter there unnumbered (demo-machine: nonum), the sections in it numbered
    //  under the chapter counter as it stands, as book's output has them)
    else if ((this.cls === "beamer" && n.cmd === "section") || (!n.star && (n.lvl ?? level) <= this.secnumdepth && !n.nonum)) {
      this.ctr[n.cmd] = step(this.ctr[n.cmd]);
      for (let l = level + 1; l < names.length; l++) this.ctr[names[l]] = 0;
      if (n.cmd === "chapter") { this.ctr.equation = 0; this.ctr.figure = 0; this.ctr.table = 0; this.ctr.footnote = 0; }
      if (n.cmd === "section" && this.eqWithin === "section") this.ctr.equation = 0;
      for (const [k, th] of Object.entries(this.thms)) if (th.within === n.cmd) this.thmCtr[k] = 0;
      // (the document's own format for this level or one above it, \thesection as \Roman{section}: filled in from the
      //  renderer's counters, an empty one an empty number; else, or when it can't be read, LaTeX's default)
      if (!n.star && (this.book || level >= 1)) {
        const own = names.slice(this.book ? 0 : 1, level + 1).some((c) => Object.hasOwn(this.fmt, "the" + c));
        const f = own ? this.evalFmt("the" + n.cmd) : null;
        num = f ?? this.secNum(level); numbered = true;
      }
    }
    if (n.cmd === "chapter" && this.book) {
      this.flushFootnotes(flow);
      // (report's and book's \chapter start a new page, as LaTeX's \clearpage; book's blank left-hand page before it
      //  isn't drawn, as no page without ink is)
      if (this.cls === "report" || this.cls === "book") { flow.pageBreak(); this.col = 1; }
    }
    const id = this.nid("sec");
    // (only a numbered heading is a label's target: a \label after a starred one, or one past secnumdepth, is the last
    //  numbered one's, as in TeX)
    if (num || numbered) { this.setTarget(num, id, n.cmd); if (num === "") this.target.empty = true; }
    const title = this.inline(n.kids, ctx);
    this.labelName = noHt(title);
    // (an unstarred part says "Part" with its numeral, which TeX leaves empty at 0 or less)
    if (n.cmd === "part") flow.block('<h1 class="part" id="' + id + '">' + (!n.star ? '<div class="partnum">Part ' + num + "</div>" : "") + title + "</h1>");
    else if (n.cmd === "chapter") flow.block('<h1 class="chapter" id="' + id + '">' + (num ? '<div class="chapnum">' + (this.appendix ? "Appendix " : "Chapter ") + esc(num) + "</div>" : "") + title + "</h1>");
    // (a run-in heading: \paragraph's, and any \@startsection's with an afterskip not above zero; in the AMS classes
    //  every level below \section, its number and its title each closed by a period, as amsart's output has them)
    else if (n.runin ?? level >= (ams ? 2 : 4)) { flow.par(); flow.html('<span class="runin" id="' + id + '">' + (num ? esc(num) + (ams ? ". " : " ") : "") + title + (ams && /[^.,;:?!\s]$/.test(title.replace(/<[^>]*>/g, "").trim()) ? "." : "") + "</span> ", ctx.st); }
    else flow.block("<h" + (level + 1) + ' id="' + id + '">' + (num ? '<span class="secnum">' + (ams && this.cls !== "amsbook" && this.appendix && level === 1 ? "Appendix " : "") + esc(num) + (ams ? "." : "") + "</span>" : "") + title + "</h" + (level + 1) + ">");
    if (level <= 2 && (num || n.cmd === "chapter" || n.cmd === "part")) this.toc.push({ level, num, title: noHt(title), id });
    flow.noindent = true;
  }
  footnote(n, ctx, flow) {
    // (\footnote[n]: that number, signed, within TeX's limit, the counter not stepped, as in LaTeX; anything else (TeX
    //  would read its leading number and set the rest as text, \footnote[2a] as 2 and a stray "a") the counter, and said)
    const opt = n.short ?? "", num = /^\s*[+-]?\d+\s*$/.test(opt);
    if (!num && opt.trim()) this.problem("footnote", "\\footnote[" + opt.trim().slice(0, 40) + "]: not a number; TeX would read its leading digits and set the rest as text");
    const k = num ? Math.max(-2147483647, Math.min(2147483647, +opt)) : (this.ctr.footnote = step(this.ctr.footnote)), id = this.nid("fn");
    const save = this.target;
    this.setTarget(String(k), id, "footnote");
    const f = new Flow(false);
    this.walk(n.kids, Object.assign({}, ctx, { st: { al: "" } }), f);
    this.fnotes.push({ k, id, html: f.finish().join("") });
    this.target = save;
    flow.html('<sup class="fnref"><a href="#' + id + '">' + k + "</a></sup>", ctx.st);
  }
  // (a title field's \thanks: the field's own notes, replaced when the field is (an article's second \author), added to
  //  when it adds (amsart's))
  fieldThanks(field, fn, add = false) {
    const k0 = this.meta.thanks.length; this.inTF = true; fn(); this.inTF = false;
    const ks = [...this.meta.thanks.keys()].slice(k0), tf = this.meta.tf;
    tf[field] = add ? (tf[field] ?? []).concat(ks) : ks;
  }
  field(f, a, ctx) { this.fieldThanks(f, () => { [this.meta[f], this.metaSage[f]] = this.captured(() => this.inline(a, ctx)); }); }
  // (the notes \maketitle prints, each with its number, in TeX's order: those given outside the fields since the title
  //  before (from..to), then the fields', counted on from the footnotes before the title; a replaced field's are gone)
  thanksOrder(m) {
    const out = [];
    for (let k = m.from ?? 0; k < (m.to ?? m.thanks.length); k++) if (this.loose[k] !== undefined) out.push([k, this.loose[k]]);
    let n = m.base ?? 0; for (const f of FIELDS) for (const k of m.tf[f] ?? []) out.push([k, ++n]);
    return out;
  }
  showNotes(m) { for (const [k] of this.thanksOrder(m)) for (const x of this.metaSage.thanks[k]) this.sageShown.add(x); }
  // (titling's \maketitle: it leaves the title's commands working, and prints a date given)
  titling() { return this.loaded("pkg", "titling"); }
  // (a title printed on a page of its own: book's and report's, article's with the titlepage option; its notes are that
  //  page's, numbered, before the body)
  // (amsbook's title is a page of its own whatever its options: its notitlepage changes nothing, as pdfLaTeX's two pages)
  titlePage() { const o = String(this.clsOpt || ""); return this.cls === "amsbook" || (!/\bnotitlepage\b/.test(o) && (/^(book|report)$/.test(this.cls) || /\btitlepage\b/.test(o))); }
  // (whether a \maketitle prints a title block: beamer's with only an institute or a date too, llncs's always)
  hasTitle(m) { return m.title || m.author || m.subtitle || this.cls === "llncs" || (this.cls === "beamer" && (m.institute || m.date) !== ""); }
  // (a title block's place, and the title's fields as they are there: a later \title is the next \maketitle's)
  titleMark(flow, base = this.ctr.footnote) {
    const m = this.meta, t = { ...m, tf: { ...m.tf }, from: this.tkFrom, to: m.thanks.length, base, sage: { ...this.metaSage } };
    this.titles.push(t);
    if (this.hasTitle(m)) { this.tkFrom = t.to; delete m.tf.other; }
    // (llncs's \maketitle clears the fields; beamer's and tufte's notes step the footnote number; acmart's abstract, set after it, is numbered with the text; elsewhere it starts again)
    if (this.cls === "llncs" && !this.titling()) { m.title = m.subtitle = m.author = m.institute = null; m.tf = {}; }
    if (NUM_NOTES.test(this.cls)) for (const [k, n] of this.thanksOrder(t)) { if (this.loose[k] == null) this.ctr.footnote = n; }
    else if (this.cls !== "acmart") this.ctr.footnote = 0;
    this.tnOut = false; flow.block("\u0001TITLE" + (this.titles.length - 1) + "\u0002");
  }
  // (after \maketitle these classes' \title, \author, \date, \thanks and \maketitle do nothing: their words are text; titling's
  //  \maketitle leaves them working)
  titleOff() { return this.titleSeen && !this.titling() && /^((ext)?(article|report|book)|ams.*)$/.test(this.cls); }
  // (\keywords and \subjclass: the title's before it (set), printed where they are written after it, as llncs's in its
  //  abstract; acmart and beamer print none there)
  lateWords(label, a, ctx, flow, set) {
    this.inKw = true; const h = this.inline(a, ctx); this.inKw = false;
    if (!this.titleSeen || /^(acmart|beamer)$/.test(this.cls)) set(h);
    else flow.block('<div class="keywords"><b>' + label + "</b> " + h + "</div>");
  }
  // (the title's notes end the title's page: at the first page break or footnote flush after \maketitle, once)
  titleNotesHere(flow) { if (this.titleSeen && !this.tnOut && !this.tnHold && this.cls !== "beamer") { this.tnOut = true; const k = this.titles.length - 1; if (k >= 0 && this.titleNotes(this.titles[k])) flow.block("\u0001TN" + k + "\u0002"); } }
  flushFootnotes(flow) {
    // (the paragraph first: a page break it holds ends its page, and that page's notes are set there, once)
    if (!flow.inline) flow.par();
    // (the title's notes (\thanks; the AMS classes' date, subject classes and key words) ahead of the first page's
    //  footnotes: titleNotes, once the title is known)
    this.titleNotesHere(flow);
    if (!this.fnotes.length) return;
    const fs = this.fnotes; this.fnotes = [];
    flow.block('<div class="footnotes">' + fs.map((x) => '<div class="fn" id="' + x.id + '"><sup>' + x.k + "</sup> " + x.html.replace(/^<div class="p[^"]*">|<\/div>$/g, "") + "</div>").join("") + "</div>");
  }
  caption(n, ctx, flow) {
    const fl = this.floatKind || "figure";
    this.ctr[fl] = step(this.ctr[fl]);
    const num = (this.book ? this.numOf("chapter") + "." : "") + this.ctr[fl];
    const id = this.nid(fl);
    this.setTarget(num, id, fl);
    const text = this.inline(n.kids, ctx);
    this.labelName = noHt(text);
    flow.block('<div class="caption" id="' + id + '"><span class="capnum">' + (fl === "table" ? "Table " : "Figure ") + esc(num) + ":</span> " + text + "</div>");
  }

  // ---- environments
  env(n, ctx, flow) {
    const env = n.env;
    const c2 = Object.assign({}, ctx, { st: Object.assign({}, ctx.st) });
    if (this.fm && !n.user && this.fmEnv(env, n, c2, flow)) return;
    if (MATH_ENVS.has(env)) return this.mathEnv(n, ctx, flow);
    if (LIST_ENVS.has(env)) return this.list(n, c2, flow);
    if (Object.hasOwn(this.thms, env)) return this.ov && !this.noamsthm ? this.bblock(n, c2, flow, this.thms[env]) : this.theorem(n, c2, flow);
    switch (env) {
      case "center": case "flushleft": case "flushright": {
        c2.st.al = env === "center" ? "c" : env === "flushleft" ? "l" : "r";
        const b = flow.open("div", ' class="' + env + '"'); this.walk(n.kids, c2, flow); flow.close(b); return;
      }
      case "quote": case "quotation": case "verse": { const b = flow.open("blockquote", ' class="' + env + '"'); this.walk(n.kids, c2, flow); flow.close(b); return; }
      case "abstract": {
        // (in the AMS classes an abstract before \maketitle is printed by it, after the title: here kept, and put in the
        //  title block if one is printed; otherwise where it was written)
        if (this.ams() && !this.titleSeen) {
          const f = new Flow(false), b = f.open("div", ' class="abstract"', '<div class="abshead">Abstract.</div>'); this.walk(n.kids, c2, f); f.close(b);
          (this.abstracts ??= []).push(f.finish().join("")); flow.block("\u0001A" + (this.abstracts.length - 1) + "\u0002"); return;
        }
        const b = flow.open("div", ' class="abstract"', '<div class="abshead">Abstract' + (this.ams() ? "." : "") + "</div>"); this.walk(n.kids, c2, flow); flow.close(b); return;
      }
      case "proof": {
        if (this.ov && !this.noamsthm) return this.bblock(n, c2, flow, { proof: true });
        let kids = n.kids; let head = "Proof";
        const [o, j] = this.opt(kids, -1); if (o) { head = this.inline(o, ctx); kids = kids.slice(j + 1); }
        const b = flow.open("div", ' class="proof"');
        flow.html('<span class="proofhead">' + head + ".</span> ", c2.st);
        this.proofBody(kids, c2, flow);
        flow.close(b); return;
      }
      case "multicols": case "multicols*": {
        const [a, j] = this.arg(n.kids, -1); const k = Math.max(1, Math.min(6, parseInt(this.str(a), 10) || 2));
        const [o, j2] = this.opt(n.kids, j);
        if (o) this.walk(o, c2, flow);
        const b = flow.open("div", ' class="multicols" style="column-count:' + k + '"'); this.walk(n.kids.slice((o ? j2 : j) + 1), c2, flow); flow.close(b); return;
      }
      // (beamer: columns side by side, each a minipage of its width)
      //  [t] aligns their first lines' baselines, [T] their tops, [b] their last lines' baselines, [c] their middles (the
      //  last of these given wins; none: the class's [t], else [c]); the other options (onlytextwidth, totalwidth=) read
      //  and left; an overlay spec before them read (every step shown). Each column a column environment or beamer's short
      //  form, \column<overlay>[pos]{width} to the next \column or the end, a group of its own (its \bfseries and
      //  \color not the next one's); a column's [pos] its own alignment, its overlay its content's (its room kept)
      case "columns": {
        const [o, j0] = this.opt(n.kids, this.spec(n.kids, -1));
        const al = colAlign(o ? this.str(o) : "") || (/(^|,)\s*t\s*(,|$)/.test(this.clsOpt || "") ? "t" : "c");
        const b = flow.open("div", ' class="bcols"');
        c2.colAl = al;
        const kids = n.kids.slice(j0 + 1), at = [];
        for (let k = 0; k < kids.length; k++) if (this.csName(kids[k]) === "column") at.push(k);
        if (!at.length) this.walk(kids, c2, flow);
        else {
          this.walk(kids.slice(0, at[0]), c2, flow);
          at.forEach((k, q) => {
            const [js, spec, act] = this.ovSpec(kids, k), [po, j] = this.opt(kids, js), [w, j2] = this.arg(kids, j);
            this.column(kids.slice(j2 + 1, q + 1 < at.length ? at[q + 1] : kids.length), po, w, spec, act, Object.assign({}, c2, { st: Object.assign({}, c2.st) }), flow);
          });
        }
        flow.close(b); return;
      }
      case "lrbox": { const [a, j] = this.arg(n.kids, -1); this.saveBox(a, () => this.inline(n.kids.slice(j + 1), c2)); return; }
      case "column": { const [js, spec, act] = this.ovSpec(n.kids, -1), [po, j] = this.opt(n.kids, js), [w, j2] = this.arg(n.kids, j); this.column(n.kids.slice(j2 + 1), po, w, spec, act, c2, flow); return; }
      case "minipage": {
        let j = -1; let pos = "c"; let o;
        [o, j] = this.opt(n.kids, j); if (o) pos = this.str(o).trim()[0] || "c";
        [o, j] = this.opt(n.kids, j); [o, j] = this.opt(n.kids, j);
        const [w, j2] = this.arg(n.kids, j); const width = cssDim(this.str(w)) || "100%";
        const b = flow.open("div", ' class="minipage va-' + esc(pos) + '" style="width:' + width + '"');
        this.inMini = (this.inMini || 0) + 1;
        try { this.walk(n.kids.slice(j2 + 1), c2, flow); } finally { this.inMini--; }
        flow.close(b); return;
      }
      case "figure": case "figure*": case "table": case "table*": case "wrapfigure": case "wraptable": {
        let kids = n.kids; let cls = "float";
        if (env.startsWith("wrap")) { const [, j0] = this.opt(kids, -1); const [side, j1] = this.arg(kids, j0); const [w, j2] = this.arg(kids, j1); cls += " wrap-" + (/[lLiI]/.test(this.str(side)) ? "l" : "r"); kids = kids.slice(j2 + 1); c2.wrapW = cssDim(this.str(w)); }
        else { const [, j] = this.opt(kids, -1); kids = kids.slice(j + 1); }
        const save = this.floatKind; this.floatKind = env.startsWith("table") || env === "wraptable" ? "table" : "figure";
        c2.st.al = "c";
        const b = flow.open("div", ' class="' + cls + '"' + (c2.wrapW ? ' style="width:' + c2.wrapW + '"' : ""));
        this.walk(kids, c2, flow); flow.close(b); this.floatKind = save; return;
      }
      case "tabular": case "tabular*": case "tabularx": case "array": case "longtable": return this.tabular(n, c2, flow);
      case "thebibliography": return this.bibliography(n, c2, flow);
      case "picture": return this.picture(n, c2, flow);
      case "titlepage": case "document": case "itshape": case "bfseries": case "small": case "footnotesize": case "large": case "scope": {
        if (env === "itshape") c2.st.i = true; if (env === "bfseries") c2.st.b = true; if (Object.hasOwn(SIZES, env)) c2.st.size = SIZES[env];
        const b = flow.open("div", ' class="env-' + esc(env) + '"'); this.walk(n.kids, c2, flow); flow.close(b); return;
      }
      case "tikzpicture": {
        // (TikZ's drawing: tikz.mjs: paths, styles, transforms, \foreach; what it doesn't draw, a placeholder
        //  naming it, and check's problem says it)
        if (!figures) { this.needFigures = true; flow.block('<div class="placeholder">[tikzpicture]</div>'); return; }
        try { flow.html(this.drawTikz(this.tikzStr(n.kids), { styles: this.tikzStyles || "", label: (t, f) => tikzLabel(t, f, this.macros, this.macroSig, this.stats) }, this), c2.st); }
        catch (e) {
          if (!isTikzError(e)) throw e;
          this.problem("not-rendered", "tikzpicture (" + e.why + ")");
          flow.block('<div class="placeholder">[tikzpicture: ' + esc(e.why) + "]</div>");
        }
        return;
      }
      // (the document's own environment under one of these names: its own, as any)
      case "tikzcd": case "axis": case "pspicture": case "psmatrix": if (n.user) this.walk(n.kids, c2, flow); else flow.block(this.envPlaceholder(env, true)); return;
      // (beamer: its blocks, and each frame a slide; in another class, unknown environments as before)
      case "block": case "alertblock": case "exampleblock":
        if (this.cls === "beamer" && beamer) return this.bblock(n, c2, flow);
      // falls through
      case "frame":
        if (this.cls === "beamer" && beamer && env === "frame") return this.frame(n.kids, c2, flow);
      // falls through
      default:
        if (n.user) { this.walk(n.kids, c2, flow); return; }
        if (n.algorithm && algorithms?.environment(this, n, c2, flow, noHt)) return;
        // (another environment from a package the preview doesn't draw: circuitikz, forest, xy)
        if (Object.hasOwn(ENV_PACKAGE, env)) { flow.block(this.envPlaceholder(env, true)); return; }
        if (!Object.hasOwn(SIZES, env)) { this.unknown.set("env:" + env, (this.unknown.get("env:" + env) || 0) + 1); this.problem("environment", env); }
        else c2.st.size = SIZES[env];
        { const b = flow.open("div", ' class="env-unknown" title="' + esc(env) + '"'); this.walk(n.kids, c2, flow); flow.close(b); }
    }
  }
  // a beamer column: a minipage of its width; its [pos], if given, its alignment in the row (else the row's)
  // (its alignment its [pos], else the row's (an inline block on a line: [t] its first line's baseline, [b] its last
  //  one's, so a [t] column beside a [b] one shares one baseline, as in beamer). An overlay spec: only@ takes the column
  //  (its room too) on those steps only; alert@ and structure@ leave it shown (their highlighting not drawn); invisible@
  //  hides its content then; any other uncovers its content, its room kept: a block of its own, so a \centering in it
  //  centres its lines)
  column(kids, po, w, spec, act, ctx, flow) {
    const al = (po ? colAlign(this.str(po)) : "") || ctx.colAl || "c", only = spec && act === "only";
    const bc = flow.open("div", ' class="minipage col-' + al + (only ? " ov" : "") + '"' + (only ? ' data-ov="' + esc(spec) + '" data-ovm="only"' : "") + ' style="width:' + colWidth(this.str(w)) + '"');
    if (spec && !only && act !== "alert" && act !== "structure") { const b = flow.open("div", ' class="ov" data-ov="' + esc(spec) + '" data-ovm="' + (act === "invisible" ? "invisible" : "uncover") + '"'); this.walk(kids, ctx, flow); flow.close(b); }
    else this.walk(kids, ctx, flow);
    flow.close(bc);
  }
  // a beamer overlay specification <..> right after i: [its last index, its text normalized (step numbers, "+" and "." resolved
  // with the frame's counter: "2-", "1,3-4", "-3"), or null, its action as in <only@2>, alert steps]; outside a frame, no step spec
  ovSpec(nodes, i) {
    const k = this.spec(nodes, i);
    if (k === i) return [i, null];
    let j = i + 1; while (j < nodes.length && this.isSp(nodes[j])) j++;
    let t = ""; for (let q = j + 1; q < k; q++) if (nodes[q].t === "x" && !isCs(nodes[q].v)) t += String.fromCodePoint(codeOf(nodes[q].v));
    return this.ov ? this.overlaySpec(k, t) : [k, null];
  }
  // (a tagged row's labels made since `had`: their text is the \tag's, its argument in the row's source made (braced, or
  //  one token: \tag Z), kept as TeX for the reference to typeset as the tag is (math, \&, \textbf), and they are
  //  equations' (\autoref, \cref), even in a starred display; the target goes back to `before`, so a \label after the
  //  display is the section's, as LaTeX's group gives)
  tagLabels(src, had, id, before) {
    const m = /\\tag\s*\*?\s*(?:(\{)|(\\[A-Za-z]+|\\.|[^\s\\{}]))/.exec(src);
    if (m) {
      let tex = m[2] ?? "";
      if (m[1]) {
        let d = 1, k = m.index + m[0].length;
        for (; k < src.length && d; k++) { if (src[k] === "\\") k++; else if (src[k] === "{") d++; else if (src[k] === "}") d--; }
        tex = src.slice(m.index + m[0].length, k - 1).trim();
      }
      for (const [key, v] of this.labels) if (!had.has(key)) this.labels.set(key, Object.assign({}, v, { text: tex, tex, id, kind: "equation", ckind: "equation" }));
    }
    this.target = before;
  }
  // (a tag's text as the reference shows it: typeset as the tag is (text mode, KaTeX); plain: its words)
  tagRef(L, plain) {
    // (in math (mathRef's "tex"): the tag's own TeX, between TAG_TEX marks, for KaTeX to typeset in place)
    if (plain === "tex") return TAG_MARK + L.tex + TAG_MARK;
    const html = this.math("\\text{" + L.tex + "}", false);
    return plain ? htmlPlain(html) : html;
  }
  mathEnv(n, ctx, flow) {
    const env = n.env, base = env.replace(/\*$/, ""), numbered = !env.endsWith("*") && env !== "displaymath" && env !== "math";
    if (env === "math") { flow.html(this.math(this.mathStr(n.kids), false), ctx.st); return; }
    if (base === "equation" || base === "displaymath" || base === "multline") {
      const row = {};
      const id = this.nid("eq");
      let num = null;
      const before = this.target, had = new Set(this.labels.keys());
      if (numbered) { num = this.eqNumber(); this.setTarget(num, id, "equation"); }
      let src = this.mathStr(n.kids, row);
      // (a \tag{..}'s text is its labels', as amsmath's \eqref prints it; read from the source made, after it, so the
      //  display's own citations keep their order; and the label target after the display is the one before it)
      if (row.tag) this.tagLabels(src, had, id, before);
      if (base === "multline") src = "\\begin{gathered}" + src + "\\end{gathered}";
      if (row.nonum || row.tag) { if (num) this.ctr.equation--; num = null; }
      flow.par();
      flow.block('<div class="dmath" id="' + id + '">' + this.math(src + (num ? "\\tag{" + num + "}" : ""), true) + "</div>");
      flow.noindent = true; flow.afterDisplay = true;
      return;
    }
    // multi-row: split at top-level \\ ; each numbered row gets \tag
    const rows = [[]];
    for (const k of n.kids) { if (this.csName(k) === "\\") rows.push([]); else rows[rows.length - 1].push(k); }
    const id = this.nid("eq");
    const parts = [];
    for (const r of rows) {
      const row = {};
      let num = null;
      const empty = r.every((x) => this.isSp(x));
      const before = this.target, had = new Set(this.labels.keys());
      if (numbered && !empty) { num = this.eqNumber(); this.setTarget(num, id, "equation"); }
      let src = this.mathStr(r, row);
      if (row.tag) this.tagLabels(src, had, id, before);
      if (base === "eqnarray") src = src.replace(/&/, "&").replace(/&([^&]*)&/, "&$1");
      if (row.nonum || row.tag) { if (num) this.ctr.equation--; num = null; }
      parts.push(src + (num ? "\\tag{" + num + "}" : ""));
    }
    const envName = base === "gather" ? "gather*" : base === "alignat" ? "align*" : base === "flalign" ? "align*" : "align*";
    let body = parts.join("\\\\");
    if (base === "alignat") body = body.replace(/^\s*\{[^}]*\}/, "");
    flow.par();
    flow.block('<div class="dmath" id="' + id + '">' + this.math("\\begin{" + envName + "}" + body + "\\end{" + envName + "}", true) + "</div>");
    flow.noindent = true; flow.afterDisplay = true;
  }
  list(n, ctx, flow) {
    const env = n.env;
    const kind = env === "description" ? "desc" : /enum/.test(env) ? "enum" : "item";
    const depth = this.lists.filter((x) => x.kind === kind).length + 1;
    const L = { kind, depth, n: 0, li: null };
    this.lists.push(L);
    const b = flow.open(kind === "enum" ? "ol" : "ul", ' class="list ' + kind + " d" + Math.min(depth, 4) + '"');
    const kids = n.kids;
    let i = 0;
    // anything before the first \item renders as plain content
    const walkUntilItem = (from) => { let j = from; for (; j < kids.length; j++) if (this.csName(kids[j]) === "item") break; return j; };
    const first = walkUntilItem(0);
    // (beamer: itemize[<+->] gives every item that spec, an item's own <..> instead)
    let lead = kids.slice(0, first), dflt = null;
    if (this.ov) { const [o, oj] = this.opt(lead, -1); if (o && this.isChar(o[0], 60)) { dflt = this.str(o).trim().replace(/^<|>$/g, ""); lead = lead.slice(oj + 1); } }
    // (enumitem's options: read, not shown; label= and ref= give each item's label and what \ref names it by)
    let eo = null;
    if (dflt === null) { const [o, oj] = this.opt(lead, -1); if (o && !this.isChar(o[0], 60)) { eo = enumitemOpts(this.str(o)); if (eo) lead = lead.slice(oj + 1); } }
    const tpl = eo ? eo.label ?? eo["label*"] ?? null : null;
    L.refTpl = eo?.ref ?? tpl;
    if (eo && kind === "enum" && eo.start !== undefined && /^\s*-?\d+\s*$/.test(eo.start)) L.n = parseInt(eo.start, 10) - 1;
    this.walk(lead, ctx, flow);
    i = first;
    while (i < kids.length) {
      // \item[label] (and beamer's \item<2->[label])
      const [si, ispec] = this.ovSpec(kids, i);
      const spec = ispec ?? (dflt !== null ? this.ovNorm(dflt) : null);
      const [o, j] = this.opt(kids, si);
      if (L.li) flow.close(L.li);
      let lbl;
      if (o) lbl = this.inline(o, ctx);
      else if (kind === "enum") {
        L.n = step(L.n);
        const nums = this.lists.filter((x) => x.kind === "enum").map((x) => x.n);
        const d = depth;
        lbl = d === 1 ? nums[0] + "." : d === 2 ? "(" + alph(nums[1]) + ")" : d === 3 ? roman(nums[2]) + "." : Alph(nums[3]) + ".";
        lbl = esc(lbl);
        if (tpl !== null) { lbl = this.labelHtml(labelFill(tpl, L.n), false); }
        // (the document's own \labelenumi or \theenumi, in force here: filled in; else LaTeX's)
        else {
          const r = ["i", "ii", "iii", "iv"][d - 1];
          if (r && (Object.hasOwn(this.fmt, "labelenum" + r) || Object.hasOwn(this.fmt, "theenum" + r))) { const s = this.evalFmt("labelenum" + r, this.enumVals()); if (s !== null) lbl = this.labelHtml(s, false); }
        }
        // (what \ref gives, as LaTeX composes it, \p@enumN\theenumN: each level's \theenum is enumitem's ref= or
        //  label= filled in, else LaTeX's own (1, a, i, A); the prefix is LaTeX's, from the levels above: none, then
        //  \theenumi, then \theenumi(\theenumii), then that and \theenumiii. So T1) above a default list's (a) above i
        //  gives T1)(a)i, and T1) above Sa) above i gives T1)(Sa))i, as pdflatex with enumitem does)
        const t = this.lists.filter((x) => x.kind === "enum").map((x) => this.theOf(x));
        const pre = d === 1 ? "" : d === 2 ? t[0] : t[0] + "(" + t[1] + ")" + (d >= 4 ? t[2] : "");
        // (an item of a list with its own label= or ref= is that alone, as enumitem gives it: Sa), not T1)Sa))
        this.setTarget(L.refTpl != null ? t[t.length - 1] : pre + t[t.length - 1], "", "item");
      } else if (kind === "item") lbl = tpl !== null ? this.labelHtml(tpl, false) : (this.itemLbls ?? ["•", "–", "∗", "·"])[Math.min(depth, 4) - 1];
      else lbl = "";
      const id = this.nid("it"); if (kind === "enum" && !o) this.target.id = id;
      L.li = flow.open("li", ' id="' + id + '"' + (spec ? ' class="ov" data-ov="' + esc(spec) + '" data-ovm="uncover"' : ""), kind === "desc" ? (lbl ? '<span class="dlabel">' + lbl + "</span> " : "") : '<span class="lbl">' + lbl + "</span>");
      const next = walkUntilItem(j + 1);
      this.walk(kids.slice(j + 1, next), ctx, flow);
      i = next;
    }
    if (L.li) flow.close(L.li);
    flow.close(b);
    this.lists.pop();
  }
  // Shared by ordinary proofs and beamer's proof blocks. \qedhere places the symbol once, even in math.
  proofBody(kids, ctx, flow, symbol = '<span class="qed">∎</span>', math = "\\blacksquare") {
    const outer = this.qed, qed = this.qed = { here: false, symbol, math };
    try { this.walk(kids, ctx, flow); } finally { this.qed = outer; }
    if (!qed.here) flow.html(symbol, ctx.st);
  }
  // The counter and label target are the same even when a template hides the number.
  theoremTarget(n, th) {
    let num = "";
    if (!th.star) {
      const key = th.shared || n.env;
      const t2 = this.thms[key] || th;
      this.thmCtr[key] = (this.thmCtr[key] || 0) + 1;
      const w = t2.within;
      num = (w ? this.numOf(w) + "." : "") + this.thmCtr[key];
    }
    const id = this.nid("thm");
    this.setTarget(num, id, n.env);
    return { num, id };
  }
  theorem(n, ctx, flow) {
    const th = this.thms[n.env];
    const { num, id } = this.theoremTarget(n, th);
    let kids = n.kids; let note = "";
    const [o, j] = this.opt(kids, -1); if (o) { note = " (" + this.inline(o, ctx) + ")"; kids = kids.slice(j + 1); }
    const c2 = Object.assign({}, ctx, { st: Object.assign({}, ctx.st, { i: th.style === "plain" ? true : ctx.st.i }) });
    const b = flow.open("div", ' class="thm thm-' + th.style + '" id="' + id + '"');
    flow.html('<span class="thmhead">' + esc(th.title) + (num ? " " + esc(num) : "") + "</span>" + note + (this.noamsthm || !this.amsthm ? " " : th.style === "remark" ? ". " : '<span class="thmhead">.</span> '), Object.assign({}, c2.st, { i: false }));
    this.walk(kids, c2, flow);
    flow.close(b);
  }
  tabular(n, ctx, flow) {
    let kids = n.kids; let j = -1;
    // (tabularx's width: the table's, its X columns sharing what the others leave, each as wide as the others (a
    //  sign read, a share of the line over 1 kept); without an X column, the width only where \extracolsep{\fill}
    //  spreads the columns over it; tabular*'s read and dropped)
    let tw = null;
    if (n.env === "tabular*" || n.env === "tabularx") {
      let wa; [wa, j] = this.arg(kids, j);
      const t = this.str(wa).trim().replace(/^\+\s*/, ""), m = /^(\d*\.?\d*)\s*\\(?:textwidth|linewidth|columnwidth|hsize)\s*$/.exec(t);
      if (n.env === "tabularx") tw = m ? Math.min(1000, m[1] === "" ? 100 : parseFloat(m[1]) * 100).toFixed(2) + "%" : cssDim(t);
    }
    let o; [o, j] = this.opt(kids, j); void o;
    const [specN, j2] = this.arg(kids, j);
    kids = kids.slice(j2 + 1);
    // column spec
    // (the preamble as LaTeX reads it (expandStars): its columns and, between them, @{...} material, each a slot of
    //  its own (a cell of its own in every row, so it lines up down the table, as LaTeX's does), | rules counted on the
    //  slot before them (|| a double rule), a p/m/b width with its sign; a column next to @ material has no padding on
    //  that side)
    // Keep array's declarations as expanded nodes, including their source positions. The compact placeholders
    // survive *{n}{...} expansion; their braces contain an index, never document text to parse or execute again.
    const material = [];
    let stateful = false;
    const hasCounter = (ns) => ns.some((x) => x.counter || (x.t === "g" && hasCounter(x.kids)));
    const specText = (ns) => {
      let out = "", last = "";
      for (const x of ns) {
        if (x.t !== "g") { const t = this.str([x]); out += t; for (const c of t) if (!/\s/.test(c)) last = c; }
        else {
          if (last === ">" || last === "<" || last === "!") { const counter = x.counter || hasCounter(x.kids); stateful ||= counter; const nodes = counter ? [] : x.kids; nodes.unsupported = !!counter; material.push(nodes); out += "{" + (material.length - 1) + "}"; }
          else out += "{" + (last === "@" ? this.str(x.kids) : specText(x.kids)) + "}";
          last = "}";
        }
      }
      return out;
    };
    const spec = this.str(specN), slots = [], cols = [];
    let borderL = 0, before = [], beforeBad = false;
    for (let s = expandStars(specText(specN)), p = 0; p < s.length; p++) {
      const ch = s[p], q = s[p + 1] === "{" ? braceEnd(s, p + 1) : -1;
      if (ch === "|") { if (slots.length) slots[slots.length - 1].br = (slots[slots.length - 1].br || 0) + 1; else borderL++; continue; }
      if ("lcrX".includes(ch)) { const c = { col: true, al: ch === "X" ? "l" : ch, x: ch === "X", para: ch === "X", before, bad: beforeBad }; slots.push(c); cols.push(c); before = []; beforeBad = false; continue; }
      if ("pmb".includes(ch) && q > 0) { const c = { col: true, al: "l", w: cssDim(s.slice(p + 2, q).trim().replace(/^\+\s*/, "")), para: true, before, bad: beforeBad }; slots.push(c); cols.push(c); before = []; beforeBad = false; p = q; continue; }
      if (ch === "@" && q > 0) { slots.push({ sep: s.slice(p + 2, q) }); p = q; continue; }
      if ("><!".includes(ch) && q > 0) {
        const ns = material[Number(s.slice(p + 2, q))] || [];
        if (ch === ">") { before = ns.concat(before); beforeBad ||= ns.unsupported; }
        else if (ch === "<" && cols.length) { const c = cols[cols.length - 1]; c.after = ns.concat(c.after || []); c.bad ||= ns.unsupported; }
        else if (ch === "!") slots.push({ sep: "", nodes: ns });
        p = q; continue;
      }
    }
    slots.forEach((sl, k) => { if (!sl.col) return; if (slots[k - 1]?.sep !== undefined && !slots[k - 1].nodes) sl.padL = true; if (slots[k + 1]?.sep !== undefined && !slots[k + 1].nodes) sl.padR = true; });
    // (@ material's text: plain text, a braced group's, $math$, \textbf / \textit / \emph of text; anything else, its
    //  room only)
    const atText = (t) => {
      if (/^\s+$/.test(t)) return "&nbsp;";   // (@{ }: a space between the columns)
      // (spaces around the material are its own: @{ to } is " to ")
      const lead = /^\s/.test(t) ? "&nbsp;" : "", trail = /\s$/.test(t) && t.trim() ? "&nbsp;" : "";
      const inner = (() => {
      t = String(t).trim();
      let m;
      if ((m = /^\{([^{}]*)\}$/.exec(t))) t = m[1];
      if ((m = /^\$([^$]*)\$$/.exec(t))) return this.math(m[1], false);
      if ((m = /^\\(textbf|textit|emph)\s*\{([^{}\\$]*)\}$/.exec(t))) return "<span class=\"" + (m[1] === "textbf" ? "b" : "it") + "\">" + esc(m[2]) + "</span>";
      return /[\\{}$]/.test(t) ? "" : esc(t);
      })();
      return inner ? lead + inner + trail : "";
    };
    if (n.env === "array") return this.arrayEnv(n, ctx, flow);
    const rows = [{ cells: [[]], top: false }];
    for (let k = 0; k < kids.length; k++) {
      const x = kids[k];
      if (x.t === "x" && !isCs(x.v) && catOf(x.v) === CAT.ALIGN) { rows[rows.length - 1].cells.push([]); continue; }
      const nm = this.csName(x);
      if (nm === "\\" || nm === "tabularnewline") { const [, k2] = this.opt(kids, k); k = k2; rows.push({ cells: [[]], top: false }); continue; }
      if (nm === "hline" || nm === "toprule" || nm === "midrule" || nm === "bottomrule") { const r = rows[rows.length - 1]; if (r.cells.length === 1 && r.cells[0].every((y) => this.isSp(y))) r.top = true; else r.bottom = true; continue; }
      if (nm === "cline" || nm === "cmidrule") { const [, k2] = this.arg(kids, k); k = k2; continue; }
      rows[rows.length - 1].cells[rows[rows.length - 1].cells.length - 1].push(x);
    }
    if (rows.length && rows[rows.length - 1].cells.length === 1 && rows[rows.length - 1].cells[0].every((y) => this.isSp(y))) {
      const last = rows.pop(); if (last.top && rows.length) rows[rows.length - 1].bottom = true;
    }
    const nX = cols.filter((c) => c.x).length;
    // (the cells' text: the table's size and colour are the span's around it (flow.html below), not set again inside each
    //  cell: a table in \footnotesize text as small as that text, not .8 of it)
    const cctx = this.innerCtx(ctx);
    // (without an X column the width only for l, c and r columns spread by \extracolsep{\fill}: p columns keep their
    //  widths, the extra space between them, which a table can't draw, so not taken)
    const spread = tw && (nX || (/\\extracolsep\s*\{\s*\\fill/.test(spec) && !cols.some((c) => c.w)));
    let h = '<table class="tabular' + (borderL === 1 ? " bl" : "") + '"' + (spread ? ' style="width:' + tw + '"' : "") + "><tbody>";
    const rule = (k) => (k > 1 ? "3px double currentColor" : "1px solid currentColor");
    // (an @ slot's cell; blank (its room only) where a \multicolumn replaced the template it belongs to)
    // These declarations affect the cell's box rather than its inline text. Parse them once per template,
    // consuming columncolor's model, colour and optional overhangs so none of its arguments becomes cell text.
    const declCache = new Map(), emptyDecl = { nodes: [] }, saidDecls = new Set();
    const alignment = { centering: "c", raggedleft: "r", raggedright: "l", Centering: "c", RaggedLeft: "r", RaggedRight: "l" };
    // Check whole templates before running either half. An unsupported command must not leave a suffix
    // (especially a closing math shift) attached to otherwise plain cell text.
    const unsupported = (ns, mode = { math: false }) => ns.some((x) => {
      const name = this.csName(x);
      if (this.isMathTok(x) || ["(", ")", "[", "]"].includes(name)) { mode.math = !mode.math; return false; }
      if (x.t === "g") return unsupported(x.kids, { ...mode });
      return name && !mode.math && !this.draws(name) && !Object.hasOwn(alignment, name) && name !== "columncolor";
    });
    const declarations = (ns) => {
      if (!ns.length) return emptyDecl;
      if (declCache.has(ns)) return declCache.get(ns);
      const d = { nodes: [] };
      for (let k = 0; k < ns.length; k++) {
        const name = this.csName(ns[k]);
        if (name === "arraybackslash") continue; // row splitting has already read \\ and \tabularnewline
        if (Object.hasOwn(alignment, name)) { d.al = alignment[name]; continue; }
        if (name === "columncolor") {
          const [o, j] = this.opt(ns, k), [a, j2] = this.arg(ns, j);
          d.bg = this.colorOf(this.str(a).trim(), o ? this.str(o) : null);
          k = this.opt(ns, this.opt(ns, j2)[1])[1]; continue;
        }
        d.nodes.push(ns[k]);
      }
      declCache.set(ns, d); return d;
    };
    const stripRules = (ns) => {
      const out = [];
      for (let k = 0; k < ns.length; k++) {
        const x = ns[k], name = this.csName(x);
        if (x.t === "g") { const kids = stripRules(x.kids); if (!kids) return null; out.push({ ...x, kids }); continue; }
        if (name === "vline") continue;
        if (name !== "vrule") { out.push(x); continue; }
        // Keep neighbouring text. A rule may consume width, height and depth dimensions in any order.
        for (;;) {
          let q = k + 1; while (this.isSp(ns[q])) q++;
          const word = ["width", "height", "depth"].find((w) => [...w].every((c, j) => this.isChar(ns[q + j], c.charCodeAt(0)) || this.isChar(ns[q + j], c.toUpperCase().charCodeAt(0))));
          if (!word) break;
          const [, end] = this.dimen(ns, q + word.length - 1, false);
          if (end < q + word.length) { if (!saidDecls.has("rule dimension")) { saidDecls.add("rule dimension"); this.problem("not-rendered", "array insertion with an unsupported rule dimension"); } return null; }
          k = end; if (this.isSp(ns[k + 1])) k++;
        }
      }
      return out;
    };
    const insertHtml = (ns) => {
      // Raw sentinels keep Flow from discarding explicit insertion spaces. The comments cannot come from TeX
      // text (it is escaped), and disappear before the HTML leaves this helper.
      const c = Object.assign({}, cctx, { st: Object.assign({}, cctx.st) }), f = new Flow(true), mark = "<!--tabular-insertion-->";
      const nodes = stripRules(grouped(ns));
      if (!nodes) return "";
      if (unsupported(nodes)) { if (!saidDecls.has("unsupported insertion")) { saidDecls.add("unsupported insertion"); this.problem("not-rendered", "unsupported array insertion"); } return ""; }
      f.html(mark, c.st); this.walk(nodes, c, f); f.html(mark, c.st);
      const h = f.inlineHtml().split(mark).join("");
      return /\s/.test(h.replace(/<[^>]*>/g, "")) ? '<span style="white-space:pre">' + h + "</span>" : h;
    };
    const trimCell = (ns) => { let a = 0, b = ns.length; while (a < b && this.isSp(ns[a])) a++; while (b > a && this.isSp(ns[b - 1])) b--; return ns.slice(a, b); };
    const grouped = (ns) => {
      if (!ns.some((x) => this.csName(x) === "bgroup" || this.csName(x) === "egroup")) return ns;
      const root = [], stack = [root];
      for (const x of ns) {
        const name = this.csName(x);
        if (name === "bgroup") { const g = { t: "g", kids: [] }; stack[stack.length - 1].push(g); stack.push(g.kids); }
        else if (name === "egroup" && stack.length > 1) stack.pop();
        else stack[stack.length - 1].push(x);
      }
      return root;
    };
    const sepTd = (sl, blank) => '<td class="tsep" style="padding:0;' + (sl.br && !blank ? "border-right:" + rule(sl.br) + ";" : "") + '">' + (blank ? "" : sl.nodes ? insertHtml(sl.nodes) : atText(sl.sep)) + "</td>";
    // (the @ material between column k's slot and the next column's (or the end): column k's own, as LaTeX's
    //  template has it; the leading material, before the first column, the first column's)
    const sepsAfter = (k, blank) => { let o = ""; for (let q = colAt[k] + 1; q < slots.length && !slots[q].col; q++) if (slots[q].sep !== undefined) o += sepTd(slots[q], blank); return o; };
    const sepsLead = (blank) => { let o = ""; for (let q = 0; q < slots.length && !slots[q].col; q++) if (slots[q].sep !== undefined) o += sepTd(slots[q], blank); return o; };
    const colAt = cols.map((c) => slots.indexOf(c));
    for (const r of rows) {
      h += "<tr" + (r.top ? ' class="ht"' : "") + (r.bottom ? ' style="border-bottom:1px solid currentColor"' : "") + ">";
      let ci = 0, at = 0;   // (the next column, and the next slot to draw)
      for (const cell of r.cells) {
        let bad = !!cols[ci]?.bad;
        let span = 1, al = (cols[ci] || {}).al || "l", content = trimCell(cell), mc = null, tail = [];
        const mcLead = [], mcTrail = [];
        let pre = (cols[ci] || {}).before || [], post = (cols[ci] || {}).after || [];
        // \multicolumn{n}{spec}{text}, then what follows it in the cell (its text a group: the span's \bfseries not the
        // rest's); n a TeX number (texCount); a blank line before it skipped, as TeX skips it there; its spec's rules
        // (its @ material dropped first) and width in place of the columns'
        const first = cell.findIndex((y) => !this.isSp(y) && this.csName(y) !== "par");
        if (first >= 0 && this.csName(cell[first]) === "multicolumn") {
          const [a1, q1] = this.arg(cell, first); const [a2, q2] = this.arg(cell, q1); const [a3, q3] = this.arg(cell, q2);
          span = Math.max(1, Math.min(50, texCount(this.str(a1)) || 1));
          // (its own @ material kept: before its column's letter, drawn before the text; after it, after the text, with no
          //  padding on that side (an r@{\%} span's 100 is 100%); ! keeps the padding, > and < wrap the cell)
          const raw = expandStars(specText(a2)); let sp = "", seen = false; pre = []; post = []; bad = false;
          for (let p = 0; p < raw.length; p++) {
            const ch = raw[p], q = "@><!".includes(ch) && raw[p + 1] === "{" ? braceEnd(raw, p + 1) : -1;
            if (q > 0) {
              const text = raw.slice(p + 2, q), ns = material[Number(text)] || [];
              if (ch === "@" || ch === "!") (seen ? mcTrail : mcLead).push(ch === "@" ? { text } : { nodes: ns });
              else { bad ||= ns.unsupported; if (ch === ">") pre = ns.concat(pre); else post = ns.concat(post); }
              p = q; continue;
            }
            if ("lcrpmbX".includes(ch)) seen = true;
            sp += ch;
          }
          al = /c/.test(sp) ? "c" : /r/.test(sp) ? "r" : "l";
          content = trimCell(a3); tail = cell.slice(q3 + 1);
          const pm = /[pmb]\{([^{}]*)\}/.exec(sp);
          mc = { para: !!pm || /X/.test(sp), l: (/^\|+/.exec(sp) ?? [""])[0].length, r: (/\|+$/.exec(sp) ?? [""])[0].length, w: pm ? cssDim(pm[1].trim().replace(/^\+\s*/, "")) : null };
        }
        const mode = { math: false };
        if (unsupported(grouped(pre), mode) || unsupported(grouped(post), mode)) {
          bad = true;
          if (!saidDecls.has("unsupported template")) { saidDecls.add("unsupported template"); this.problem("not-rendered", (this.str(pre.concat(post)).includes("\\collectcell") ? "collectcell: " : "") + "unsupported array column declaration and its paired template"); }
        }
        let preDecl = bad ? emptyDecl : declarations(pre), postDecl = bad ? emptyDecl : declarations(post);
        if (preDecl.bad || postDecl.bad) preDecl = postDecl = emptyDecl;
        const para = mc ? mc.para : cols[ci]?.para;
        const ownAlign = grouped(content).reduce((a, x) => { const name = this.csName(x); return Object.hasOwn(alignment, name) ? alignment[name] : a; }, null);
        if (para) al = postDecl.al || ownAlign || preDecl.al || al;
        const bg = postDecl.bg || preDecl.bg;
        // (the row's leading @ material, before its first cell: blank under a \multicolumn there, whose own template
        //  replaces the first column's)
        const s0 = ci < cols.length ? colAt[ci] : slots.length;
        if (ci === 0) h += sepsLead(!!mc);
        const lastCol = Math.min(cols.length, ci + span) - 1, s1 = lastCol >= ci ? colAt[lastCol] : s0;
        const col = mc ? {} : cols[ci] || {}, last = slots[s1] || {};
        const w = mc ? mc.w : col.w, br = mc ? mc.r : last.br, bl = mc ? mc.l : ci === 0 && borderL > 1 ? borderL : 0;
        // (an X column: its share of the width; never narrower than what it holds can't break into (a word, an \mbox, a
        //  spanning heading), so no entry is drawn over the next one: when the shares can't all be kept, the browser
        //  widens the column that needs it, as TeX widens an overfull one)
        const padL = mc && mcLead.some((x) => x.nodes) && !mcLead.some((x) => x.text !== undefined);
        const padR = mc && mcTrail.some((x) => x.nodes) && !mcTrail.some((x) => x.text !== undefined);
        const style = (bg ? "background:" + bg + ";" : "") + (tw && nX && span === 1 && !mc ? (col.x ? "width:" + (100 / nX).toFixed(2) + "%;" : w ? "width:" + w + ";min-width:" + w + ";" : "width:0;white-space:nowrap;") : w ? "width:" + w + ";" : "")
          + (bl ? "border-left:" + rule(bl) + ";" : mc && ci === 0 && borderL === 1 ? "border-left:none;" : "") + (br ? "border-right:" + rule(br) + ";" : "")
          + (mc ? (mcLead.length ? "padding-left:0;" : "") + (mcTrail.length ? "padding-right:0;" : "") : (col.padL ? "padding-left:0;" : "") + ((span === 1 ? col.padR : last.padR) ? "padding-right:0;" : ""));
        // (a span takes every slot it covers: its columns and the material between them)
        const cs = Math.max(1, s1 - s0 + 1);
        // Array opens and closes inline math around an empty cell too; adjacent template shifts are not $$.
        const emptyMath = content.every((x) => this.isSp(x)) && preDecl.nodes.length === 1 && postDecl.nodes.length === 1
          && this.isMathTok(preDecl.nodes[0]) && this.isMathTok(postDecl.nodes[0]);
        let body = emptyMath ? "" : this.inline(grouped(preDecl.nodes.length || postDecl.nodes.length ? preDecl.nodes.concat(content.length ? content : [{ t: "g", kids: [] }], postDecl.nodes) : content), cctx);
        if (padL || padR) body = '<span style="' + (padL ? "padding-left:.5em;" : "") + (padR ? "padding-right:.5em;" : "") + '">' + body + "</span>";
        let cellHtml = mcLead.map((x) => x.nodes ? insertHtml(x.nodes) : atText(x.text)).join("") + body + mcTrail.map((x) => x.nodes ? insertHtml(x.nodes) : atText(x.text)).join("");
        if (tail.length) { const f = new Flow(true), c = { ...cctx, st: { ...cctx.st } }; f.html(cellHtml, c.st); this.walk(tail, c, f); cellHtml = f.inlineHtml(); }
        h += "<td" + (cs > 1 ? ' colspan="' + cs + '"' : "") + ' class="al-' + al + '"' + (style ? ' style="' + style + '"' : "") + ">" + cellHtml + "</td>";
        // (the @ material after the cell's last column, its template's: blank under a \multicolumn, whose own spec
        //  replaces it (an r@{\%} column's \multicolumn{1}{r}{250} is 250, not 250%); there even when the row stops here)
        if (lastCol >= ci && lastCol < cols.length) h += sepsAfter(lastCol, !!mc);
        ci += span; at = s1 + 1;
      }
      h += "</tr>";
    }
    h += "</tbody></table>";
    if (stateful) this.problem("not-rendered", "counter-dependent array column declarations");
    flow.html(h, ctx.st);
  }
  arrayEnv(n, ctx, flow) { flow.html(this.math("\\begin{array}" + this.mathStr(n.kids) + "\\end{array}", false), ctx.st); }
  // (the keys the document cites, \cite's through macros included and \nocite's, outside the bibliography itself (its
  //  "In ... \cite{parent}"): what BibTeX reads from the .aux, so a .bib's .bbl is made for these (inputs.ts citesDiffer);
  //  each key once, whatever its case, as BibTeX matches them; at most CITE_KEYS different keys: the first past them is
  //  a problem, said once, and over set, so the .bbl lists every entry, as \nocite{*} (inputs.ts citesWanted), never one
  //  cited past the bound left out)
  cited(n, keys) {
    if (this.inBib || !(keys !== undefined || /^cite/i.test(n?.cmd ?? ""))) return;
    // (a \DeclareMathOperator's body: its keys kept with the operator, cited where it is used, mathStr)
    if (this.citeSink) { this.citeSink.push(String(keys ?? n.key)); return; }
    const c = (this.cites ??= { all: false, keys: new Map(), over: false });
    for (const k of String(keys ?? n.key).split(",").map((x) => x.trim()).filter(Boolean)) {
      const low = k.toLowerCase();
      // (\nocite{*}: where it comes among the citations, as BibTeX adds the .bib's other entries there)
      if (k === "*") { c.all = true; c.allAt ??= c.keys.size; }
      else if (c.keys.has(low)) continue;
      else if (c.keys.size < CITE_KEYS) c.keys.set(low, k);
      else if (!c.over) { c.over = true; this.problems.push({ kind: "cites", name: k, ...this.where() }); }   // (past the 500 problems too: never silent)
    }
  }
  bibliography(n, ctx, flow) {
    this.bibSeen = true; this.inBib = true;
    const [w, j] = this.arg(n.kids, -1);
    const kids = n.kids.slice(j + 1);
    flow.block('<h2 class="bibhead">' + (this.book ? "Bibliography" : "References") + "</h2>");
    const b = flow.open("ol", ' class="bib"');
    // (the labels' column as wide as the widest label, or the {widest} argument's, as LaTeX sizes it: the page's 2.6em
    //  unless a label needs more, as [BM03] does)
    let li = null, widest = labelEm(this.str(w).trim());
    // (natbib's entries, a label's parts read by its chunk (natLabel): in author-year citations the list has no labels, else
    //  an entry is its number whatever label BibTeX gave it, "Knuth(1984)"; a label that isn't natbib's is shown as LaTeX's (an empty one, [], is none).
    //  Numbered from 1 in each list, as LaTeX numbers it, where only natbib counts an entry with a label of its own)
    const nat = this.nat, ay = !!nat?.ay; let c = 0;
    for (let i = 0; i < kids.length; i++) {
      if (this.csName(kids[i]) === "bibitem") {
        const [o, j1] = this.opt(kids, i); const [k, j2] = this.arg(kids, j1);
        if (li) flow.close(li);
        const A = ay || (o && nat) ? this.natLabel(o || [], ctx) : null, own = !!o && !A && !(nat && !/[^{}\s]/.test(this.str(o))), id = "bib-" + ++this.bibN;
        if (nat || !own) c++;
        const text = own ? this.str(o) : String(c), lab = ay ? A.short : own ? this.inline(o, ctx) : text;
        this.bib.set(this.str(k).trim(), { lab, id, num: !own ? c : /^\d+$/.test(text) ? +text : Infinity, ay: A });
        if (!ay) widest = Math.max(widest, labelEm(text));
        li = flow.open("li", ' id="' + id + '"', ...(ay ? [] : ['<span class="biblab">' + (nat?.dot ? lab + "." : "[" + lab + "]") + "</span> "]));
        i = j2; continue;
      }
      const start = i; let end = i; while (end < kids.length && this.csName(kids[end]) !== "bibitem") end++;
      this.walk(kids.slice(start, end), ctx, flow); i = end - 1;
    }
    if (li) flow.close(li);
    if (ay) b.attrs += ' style="padding-left:0"';
    else if (widest > 2.6) b.attrs += ' style="padding-left:' + widest.toFixed(2) + 'em"';
    flow.close(b); this.inBib = false;
  }

  // ---- picture (LaTeX picture environment -> SVG)
  picture(n, ctx, flow) {
    const P = new PicParser(this, n.kids, ctx);
    flow.html(P.render(), ctx.st);
  }

  ams() { return /^ams(art|book|proc)$/.test(this.cls); }
  authorInfo(nodes, i, ctx, kind) {
    const [, j0] = this.opt(nodes, i); const [a, j] = this.arg(nodes, j0);
    (this.meta.info ??= []).push({ who: this.meta.authN ?? 0, kind, h: this.inline(a, ctx) });
    return j;
  }
  // (the authors' addresses as amsart prints them, after everything else: each author's, in the order given)
  authorInfoHtml() {
    const info = this.meta.info || []; if (!info.length) return "";
    const LAB = { curraddr: "Current address", email: "Email address", urladdr: "URL" };
    const by = new Map(); for (const x of info) { if (!by.has(x.who)) by.set(x.who, []); by.get(x.who).push(x); }
    // (each author's in amsart's order, whatever the source's: address, current address, email, URL)
    const ORDER = { address: 0, curraddr: 1, email: 2, urladdr: 3 };
    for (const xs of by.values()) xs.sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
    return '<div class="amsaddr">' + [...by.values()].map((xs) => '<div class="p">' + xs.map((x) => x.kind === "address" ? '<span style="font-variant:small-caps">' + x.h + "</span>" : "<i>" + LAB[x.kind] + "</i>: " + x.h).join("<br>") + "</div>").join("") + "</div>";
  }
  amsShort(nodes, i) { return this.ams() ? this.opt(nodes, i) : [null, i]; }
  // (a list's \theenumN for its item now: enumitem's ref= or label= filled in, else LaTeX's own for its depth)
  // (a format filled in, the document's own where it gave one, else LaTeX's (\thesubsection is \thesection.\arabic
  //  {subsection}, \labelenumi \theenumi.): \the<name> replaced, then each \arabic, \alph, \Alph, \roman, \Roman of a
  //  counter with the renderer's own value (a heading's, a figure's, the enclosing items' in vals); null when anything
  //  else is left in it, or a counter this doesn't know, so the caller numbers as LaTeX's default does)
  evalFmt(name, vals = {}) {
    // (LaTeX's own; after \appendix, \thesection (a book's \thechapter) is \Alph, as \appendix sets it)
    const book = this.book, ap = this.appendix && this.cls !== "beamer", R = { chapter: book && ap ? "\\Alph{chapter}" : "\\arabic{chapter}", section: book ? "\\thechapter.\\arabic{section}" : ap ? "\\Alph{section}" : "\\arabic{section}", subsection: "\\thesection.\\arabic{subsection}",
      subsubsection: "\\thesubsection.\\arabic{subsubsection}", paragraph: "\\thesubsubsection.\\arabic{paragraph}", subparagraph: "\\theparagraph.\\arabic{subparagraph}",
      enumi: "\\arabic{enumi}", enumii: "\\alph{enumii}", enumiii: "\\roman{enumiii}", enumiv: "\\Alph{enumiv}" };
    const L = { i: "\\theenumi.", ii: "(\\theenumii)", iii: "\\theenumiii.", iv: "\\theenumiv." };
    // (null, a format given back to LaTeX's own or one this can't read: LaTeX's own)
    const def = (k) => (Object.hasOwn(this.fmt, k) && this.fmt[k] !== null ? this.fmt[k] : k.startsWith("labelenum") ? L[k.slice(9)] : R[k.slice(3)]);
    // (a format naming itself, or two each other, grows without end, n copies n times a round; LaTeX stops with an error:
    //  past FMT_MAX characters, counted as each is put in, LaTeX's own number)
    const FMT_MAX = 2000;
    let s = def(name), bad = false;
    if (s == null || s.length > FMT_MAX) return null;
    for (let k = 0, len = s.length; k < 10 && !bad && /\\the[A-Za-z]/.test(s); k++) s = s.replace(/\\the([A-Za-z]+) ?/g, (m, c) => { const v = def("the" + c); if (bad || v == null || (len += v.length) > FMT_MAX) { bad = true; return ""; } return v; });
    if (bad) return null;
    s = s.replace(/\\(arabic|roman|Roman|alph|Alph) *\{([^{}]*)\}/g, (m, f, c) => { c = c.trim(); const v = Object.hasOwn(vals, c) ? vals[c] : Object.hasOwn(this.ctr, c) ? this.ctr[c] : undefined; if (typeof v !== "number") { bad = true; return ""; } return labelFill("\\" + f + "*", v); });
    return bad || /[\\{}]/.test(s) ? null : s.trim();
  }
  // (a heading level's number as the document's format gives it where it has one in the level's chain, else LaTeX's: what
  //  a theorem, an equation or a figure numbered within it is prefixed with)
  numOf(c) {
    const names = ["chapter", "section", "subsection", "subsubsection", "paragraph", "subparagraph"], lv = names.indexOf(c);
    if (lv < 0) return this.secNum(SEC_LEVEL[c] ?? 1);
    if (names.slice(this.book ? 0 : 1, lv + 1).some((x) => Object.hasOwn(this.fmt, "the" + x))) { const f = this.evalFmt("the" + c); if (f !== null) return f; }
    return c === "chapter" ? this.chapNum() : this.secNum(lv);
  }
  // (the enclosing enumerate items' numbers, by counter: enumi, enumii, ...)
  enumVals() { const v = {}; this.lists.filter((x) => x.kind === "enum").forEach((x, k) => { if (k < 4) v["enum" + ["i", "ii", "iii", "iv"][k]] = x.n; }); return v; }
  theOf(X) {
    const r = ["i", "ii", "iii", "iv"][X.depth - 1];
    if (X.refTpl == null && r && Object.hasOwn(this.fmt, "theenum" + r)) { const s = this.evalFmt("theenum" + r, this.enumVals()); if (s !== null) return s; }
    return this.theOf0(X);
  }
  theOf0(X) { return X.refTpl != null ? this.labelHtml(labelFill(X.refTpl, X.n), true) : X.depth === 1 ? String(X.n) : X.depth === 2 ? alph(X.n) : X.depth === 3 ? roman(X.n) : Alph(X.n); }
  // (a list label from enumitem's template, its number put in: the shape switches \textup, \upshape, \normalfont and the
  //  like dropped, \textbf and \textit or \emph kept, the rest as a citation's note is typeset; plain: the text alone)
  labelHtml(t, plain) {
    t = t.replace(/\\(?:upshape|normalfont|rmfamily|mdseries|itshape|bfseries|scshape|small|footnotesize)(?![A-Za-z]) */g, "").replace(/\\(?:textup|textnormal|textrm|textmd) *\{([^{}]*)\}/g, "$1");
    const parts = t.split(/(\\(?:textbf|textit|emph) *\{[^{}]*\})/);
    return parts.map((p) => {
      const m = /^\\(textbf|textit|emph) *\{([^{}]*)\}$/.exec(p);
      if (!m) return this.noteHtml(p, plain);
      const inner = this.noteHtml(m[2], plain);
      return plain ? inner : (m[1] === "textbf" ? "<b>" + inner + "</b>" : "<i>" + inner + "</i>");
    }).join("");
  }
  // (a citation's note, \cite[\S B]{key}: its text with TeX's text symbols, ties and dashes, its $...$ as math)
  noteHtml(s, plain) {
    let out = "";
    const parts = String(s).split(/(\$[^$]*\$)/);
    for (const p of parts) {
      if (/^\$[^$]*\$$/.test(p)) { out += plain ? p.slice(1, -1) : this.math(p.slice(1, -1), false); continue; }
      // (\<return>, \<tab>: control spaces, as in the text; "." doesn't match a line end, so [\s\S])
      const t = p.replace(/\\([A-Za-z]+) ?|\\([\s\S])|[{}]|~/g, (m, name, sym) => {
        if (m === "~") return "\u00a0";
        if (sym === "\n" || sym === "\r" || sym === "\t") return " ";
        if (m === "{" || m === "}") return "";
        const k = name ?? sym;
        // (a journal's abbreviation, \cite[\apj]{k}, as in the text: the class's form once the chunk is in)
        if (name && JOURNAL_NAMES.has(k) && journalFamily(this.cls)) { if (journals) return journals[journalFamily(this.cls)][k]; this.needJournals = true; return m; }
        return Object.hasOwn(TEXT_SYMBOLS, k) ? TEXT_SYMBOLS[k] : m;
      });
      out += plain ? typo(t) : esc(typo(t));
    }
    return out;
  }
  // (a \cite or \ref in math is typeset where it stands, so its number must be known there: one before the bibliography or
  //  its \label isn't yet, as in LaTeX's first run. The render then runs a second time, as LaTeX does, taking such a
  //  reference from the first run's labels and bibliography (render, below). \nameref is left as it was: its titles are
  //  copies of this run's own)
  mathRef(n) {
    if (n.cmd !== "nameref" && !this.refKnown(n)) {
      if (this.prior) {
        const now = [this.labels, this.bib];
        [this.labels, this.bib] = [this.prior.labels, this.prior.bib];
        try { return this.resolveRef(n, "tex"); } finally { [this.labels, this.bib] = now; }
      }
      (this.mathAhead ??= []).push(n);
    }
    return this.resolveRef(n, "tex");
  }
  // (its keys: a citation's and \cref's a list, a \ref's one key, commas and all (\eqref{eq:x,y}))
  refKeys(n) {
    const cite = n.cmd === "cite" || n.cmd === "citep" || n.cmd === "citet";
    const ks = cite || n.cmd === "cref" || n.cmd === "Cref" ? String(n.key).split(",").map((k) => k.trim()).filter(Boolean) : [String(n.key)];
    return ks.map((k) => (cite ? this.bib.has(k) : this.labels.has(k)));
  }
  refKnown(n) { return this.refKeys(n).every(Boolean); }
  resolveRef(r, plain) {
    // (a starred reference, \ref*{key}: the same text, without its link)
    if (r.star && !plain) return this.resolveRef(Object.assign({}, r, { star: false }), false).replace(/<a\b[^>]*>|<\/a>/g, "");
    if ((r.cmd === "cite" || r.cmd === "citep" || r.cmd === "citet") && this.nat) return this.nat.ay ? this.ayCite(r, plain) : this.natCite(r, plain);
    if (r.cmd === "cite" || r.cmd === "citep" || r.cmd === "citet") {
      const parts = r.key.split(",").map((k) => k.trim()).filter(Boolean).map((k) => { const b = this.bib.get(k); return b ? (plain ? b.lab : '<a href="#' + b.id + '">' + b.lab + "</a>") : this.citeMiss(k, plain); });
      return "[" + this.preNote(r, plain) + parts.join(", ") + (r.opt ? ", " + this.noteHtml(r.opt, plain) : "") + "]";
    }
    if (r.cmd === "cref" || r.cmd === "Cref") return this.cref(r, plain);
    const L = this.labels.get(r.key);
    if (!L) return plain ? "??" : '<span class="missing" title="' + esc(r.key) + '">??</span>';
    // (\nameref: the title the label was under, a section's or a caption's; one that names itself, "??", as hyperref ends)
    if (r.cmd === "nameref") {
      const nm = this.nameText(r.key, plain);
      if (nm === null) return plain ? "??" : '<span class="missing" title="' + esc(r.key) + '">??</span>';
      // (all of a document's \nameref's together: at most NAME_TOTAL characters of titles, counted before each is shown)
      if ((this.nameOut = (this.nameOut ?? 0) + nm.length) > NAME_TOTAL) { this.nameSaid("past " + NAME_TOTAL + " characters of titles in all: the rest left out"); return "\u2026"; }
      return plain ? nm : L.id ? '<a class="ref" href="#' + L.id + '">' + nm + "</a>" : nm;
    }
    // (an equation's \tag: typeset, and an empty one is empty, as LaTeX prints it)
    if (L.tex !== undefined && r.cmd !== "pageref") {
      const t = this.tagRef(L, plain), pre = r.cmd === "autoref" ? "Equation " : "", body = r.cmd === "eqref" ? "(" + t + ")" : t;
      return plain ? pre + body : L.id ? '<a class="ref" href="#' + L.id + '">' + pre + body + "</a>" : pre + body;
    }
    // (an empty number, \renewcommand{\thesection}{}, is empty, not unknown)
    let txt = L.text || (L.empty ? "" : "??");
    if (r.cmd === "eqref") txt = "(" + txt + ")";
    if (r.cmd === "pageref") txt = "↑";
    if (r.cmd === "autoref") {
      const nm = { section: "Section", subsection: "Section", subsubsection: "Section", chapter: "Chapter", equation: "Equation", figure: "Figure", table: "Table", item: "Item", footnote: "Footnote" }[L.kind]
        || (this.thms[L.kind] ? this.thms[L.kind].title : "");
      txt = (nm ? (r.cmd === "cref" ? nm.toLowerCase() : nm) + " " : "") + txt;
    }
    if (plain) return txt;
    // (\pageref: the page isn't known until the document is laid out in pages, so the mark says so; data-pageref carries
    //  the label's key for a pass after layout to fill in its page)
    if (r.cmd === "pageref") return '<a class="ref pageref" data-pageref="' + esc(r.key) + '" title="page numbers aren\u2019t known until the document is laid out in pages"' + (L.id ? ' href="#' + L.id + '"' : "") + ">" + esc(txt) + "</a>";
    return L.id ? '<a class="ref" href="#' + L.id + '">' + esc(txt) + "</a>" : esc(txt);
  }
  // (a \cite of a key with no entry: "?", as LaTeX prints it, when the document has a bibliography (its key kept as the
  //  mark's title); with none (BibTeX not run, no .bib read), the key, which is all there is to show)
  citeMiss(k, plain) {
    if (plain) return "?";
    // (a bibliography read, even one with none of the cited keys, makes a missing key "?")
    return this.bib.size || this.bibSeen ? '<span class="missing" title="' + esc(k) + '">?</span>' : '<span class="missing">' + esc(k) + "</span>";
  }
  // (natbib's note before a citation, "[see 1, p. 5]": its text and a space, first inside the brackets)
  preNote(r, plain) { return r.pre && r.pre.trim() ? this.noteHtml(r.pre, plain) + " " : ""; }
  // (a label's \nameref text: its title with the references in it resolved, as text (no link inside the link): the final
  //  pass replaces each placeholder once, so one \nameref brings in is resolved here (the hardening review, #682); null if the title
  //  names itself, directly or through others (TeX: "??"))
  nameText(key, plain, seen = new Set()) {
    const L = this.labels.get(key);
    // (only a \nameref inside a title can name a missing label here, and it asks for text)
    if (!L) return "??";
    if (seen.has(key)) return null;
    if (seen.size >= NAME_DEPTH) { this.nameSaid("titles naming titles past " + NAME_DEPTH + " deep: the rest left out"); this.nameTaint = (this.nameTaint ?? 0) + 1; return "??"; }
    // (each label's title as text, worked out once (a label reached through many titles isn't worked out again: whether it
    //  reaches a cycle doesn't depend on where it's reached from), at most NAME_MAX characters, checked before each piece
    //  is added (titles naming others twice each doubled per level: the correctness review, REF682-EXPAND-1); past it, cut and said once.
    //  A title whose working out met the depth cut depends on how deep it was reached: kept only for that depth left
    //  (nameMemoAt), so the same label named directly, or less deep, is worked out again and gets its whole title
    //  (the hardening review, #682 r3); at most NAME_DEPTH of those per label, so the work stays bounded)
    const memo = (this.nameMemo ??= new Map()), memoAt = (this.nameMemoAt ??= new Map()), left = NAME_DEPTH - seen.size;
    let m = memo.get(key);
    if (m === undefined) {
      m = memoAt.get(key)?.get(left);
      // (a result cut by depth, reused: whoever uses it is cut by depth too)
      if (m !== undefined) this.nameTaint = (this.nameTaint ?? 0) + 1;
    }
    if (m === undefined) {
      const t0 = this.nameTaint ?? 0;
      seen.add(key);
      let text = "", cycle = false, cut = false;
      for (const part of L.name.replace(/<[^>]*>/g, "").split(/(\u0001R\d+\u0002)/)) {
        const k = /^\u0001R(\d+)\u0002$/.exec(part), q = k && this.refs[+k[1]];
        const t = !q ? unesc(part) : q.cmd === "nameref" ? this.nameText(q.key, true, seen) : this.resolveRef(q, true);
        if (t === null) { cycle = true; break; }
        if (text.length + t.length > NAME_MAX) { text += t.slice(0, NAME_MAX - text.length) + "\u2026"; cut = true; break; }
        text += t;
      }
      seen.delete(key);
      if (cut) this.nameSaid("a title past " + NAME_MAX + " characters, cut");
      m = cycle ? null : text;
      if ((this.nameTaint ?? 0) === t0) memo.set(key, m);
      else { let at = memoAt.get(key); if (!at) memoAt.set(key, (at = new Map())); at.set(left, m); }
    }
    // (in HTML: the title as made, its markup kept; one with references in it, as its text, escaped once)
    //  (and a title cut at NAME_MAX, references in it or not, as the text it was cut to: what is shown is what was said,
    //  the correctness review's #682 r3 note)
    return m === null ? null : plain ? m : /\u0001R/.test(L.name) || m.length > NAME_MAX ? esc(m) : L.name;
  }
  // (each kind of cut said once, as a problem)
  nameSaid(why) { (this.nameWhy ??= new Set()).has(why) || (this.nameWhy.add(why), this.problem("expansion", "\\nameref: " + why)); }
  // cleveref's \cref and \Cref, with its defaults (TeX Live's; the correctness review's digest, gap 2): each kind named ("section 1",
  // "eq. (1)", "fig. 1"), the keys of one kind together, the kinds in the order they first come, each kind's sorted,
  // runs of three or more as "a to c"; "and" between two, commas and a last "and" between more (between kinds, ", and");
  // \Cref names the first kind capitalized; keys with no label, "??" each
  cref(r, plain) {
    const groups = new Map();
    for (const key of r.key.split(",").map((k) => k.trim()).filter(Boolean)) {
      const L = this.labels.get(key), kind = L ? L.ckind ?? L.kind : "\u0000";
      if (!groups.has(kind)) groups.set(kind, []);
      groups.get(kind).push(L ?? { missing: key });
    }
    const num = (L) => String(L.text).split(".").map(Number);
    const cmp = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1); return 0; };
    const next = (a, b) => { const x = num(a), y = num(b); return x.length === y.length && x.slice(0, -1).join() === y.slice(0, -1).join() && y.at(-1) === x.at(-1) + 1; };
    const and = (xs, oxford) => xs.length < 3 ? xs.join(" and ") : xs.slice(0, -1).join(", ") + (oxford ? ", and " : " and ") + xs.at(-1);
    const parts = [...groups].map(([kind, Ls], g) => {
      // (keys with no label: "??" each, together, as cleveref prints them: "????" for two)
      if (kind === "\u0000") return Ls.map((x) => plain ? "??" : '<span class="missing" title="' + esc(x.missing) + '">??</span>').join("");
      Ls.sort(cmp);
      const show = (L) => {
        // (an equation's \tag: typeset, as \ref does)
        if (L.tex !== undefined) { const h = "(" + this.tagRef(L, plain) + ")"; return plain ? h : L.id ? '<a class="ref" href="#' + L.id + '">' + h + "</a>" : h; }
        const t = kind === "equation" ? "(" + L.text + ")" : L.text; return plain ? t : L.id ? '<a class="ref" href="#' + L.id + '">' + esc(t) + "</a>" : esc(t);
      };
      const items = [];
      for (let i = 0; i < Ls.length; ) { let j = i; while (j + 1 < Ls.length && next(Ls[j], Ls[j + 1])) j++; if (j - i >= 2) items.push(show(Ls[i]) + " to " + show(Ls[j])); else for (let k = i; k <= j; k++) items.push(show(Ls[k])); i = j + 1; }
      const th = this.thms[kind]?.title.toLowerCase(), nm = CREF[kind] ?? (th ? [th, th + "s"] : null);
      let name = nm ? nm[Ls.length > 1 ? 1 : 0] : "";
      if (name && r.cmd === "Cref" && g === 0) name = CREF_CAP[name] ?? name[0].toUpperCase() + name.slice(1);
      // (a theorem's name is the document's own text: escaped in HTML (the correctness review, REF682-HTML-1))
      return (name ? (plain ? name : esc(name)) + " " : "") + and(items, false);
    });
    return and(parts, true);
  }
  tocHtml() {
    if (!this.toc.length) return "";
    return '<div class="toc"><h2>Contents</h2>' + this.toc.map((t) => '<div class="toc' + t.level + '"><a href="#' + t.id + '">' + (t.num ? '<span class="tocnum">' + esc(t.num) + "</span>" : "") + t.title.replace(/<a [^>]*>|<\/a>/g, "") + "</a></div>").join("") + "</div>";
  }
  // an item rendered: shown, unless in the preamble; inside a title field (\title, \author, \date, \institute, \thanks),
  // kept with that field instead, and shown only if \maketitle or \titlepage prints it (run)
  sageSeen(k) { if (this.sageField) this.sageField.push(k); else if (!this.inPreamble) this.sageShown.add(k); }
  // (Magma, a Sagebrush extension: each name used says so once, as real LaTeX has no such command or environment)
  magmaUsed(it, env) { if (!isMagma(it)) return; const nm = env || "magma"; (this.magmaNames ??= new Set()).has(nm) || (this.magmaNames.add(nm), this.problem("sbonly", nm)); }
  /** fn's result, and the SageTeX items it rendered (a title field's) */
  // a saved box: its HTML and SageTeX items, by the box's name as written (\saved); shown by \usebox, its items then
  // shown too (a box never used is never shown, as in TeX)
  boxName(a) { return this.str(a).trim(); }
  saveBox(a, fn) { const [h, keys] = this.captured(fn); this.boxes.set(this.boxName(a), { h, keys: [...new Set(keys)] }); }
  // (the text of a box or span the flow wraps in the run's own style (flow.html(..., ctx.st)): its size and colour are that
  //  span's, so not set again inside it (a \mbox or \alert in \large text as large as that text, not 1.2 of it))
  //  A size switch inside it is then relative to that span's size (styleOpen's inh). Its colour is the span's too, unless
  //  the box has a colour of its own (clear: \alert, \structure: theirs, not the text's around)
  innerCtx(ctx, clear = false) {
    const eff = ctx.st.size === "=" ? ctx.st.inh : ctx.st.size;
    return Object.assign({}, ctx, { st: Object.assign({}, ctx.st, { size: eff ? "=" : "", inh: eff || undefined }, clear ? { color: "" } : {}) });
  }
  captured(fn) { const prev = this.sageField; this.sageField = []; try { return [fn(), this.sageField]; } finally { this.sageField = prev; } }
  // (acmart's, IEEEtran's, proc's and llncs's \\maketitle print no date, \\date{} given or not; amsart's only one given. Its SageTeX is
  //  still run, as before: a hidden item stops the runners, so hiding it would block the body's items, issue #3594)
  noDate() { return !this.titling() && /^(acmart|IEEEtran|proc|llncs)$/.test(this.cls); }
  titleHtml(m) {
    const fh = this.fmTitle?.(); if (fh != null) return fh;
    const bm = this.cls === "beamer", own = this.titling() && /^(ams|acmart)/.test(this.cls), ams = this.ams() && !own;
    if (!this.hasTitle(m)) return "";
    // (titling's title in the AMS classes and acmart: no author, and only a date given)
    if (own) m = { ...m, author: "", authors: [], date: m.date ?? "" };
    if (this.cls === "llncs") m = { ...m, title: m.title ?? "No Title Given", author: m.author ?? "No Author Given", institute: this.titling() ? "" : m.institute ?? "No Institute Given" };
    // (the AMS classes' date is a note of the first page's, "Date: ...", as amsart prints it: titleNotes)
    const date = this.noDate() || ams ? "" : m.date ?? "";
    // (the AMS classes' authors joined as amsart joins them: "A and B", "A, B, and C")
    const A = m.authors ?? [], au = /^ams(art|proc)$/.test(this.cls) && A.length > 1 ? A.slice(0, -1).join(", ") + (A.length > 2 ? ", and " : " and ") + A[A.length - 1] : m.author;
    return '<div class="titleblock">' + (m.title ? '<div class="title">' + m.title + "</div>" : "") + (m.subtitle ? '<div class="subtitle">' + m.subtitle + "</div>" : "") + (this.titleRule?.() ?? "") + (au ? '<div class="author">' + au + "</div>" : "") + (m.institute ? '<div class="institute">' + m.institute + "</div>" : "") + (date ? '<div class="date">' + date + "</div>" : "") +
      (bm ? this.titleNotes(m) : "") + "</div>" + (this.absInTitle || "");
  }
  // (the title's notes, as LaTeX sets them at the foot of the first page, before its footnotes: \thanks's, marked by
  //  the footnote symbols; in the AMS classes the date, the subject classes and the key words first, and \thanks's
  //  unmarked)
  titleNotes(m) {
    const art = /^ams(art|proc)$/.test(this.cls), ams = this.ams();
    // (a note closed by a period unless it ends in punctuation: every one in amsart and amsproc, only \thanks's in amsbook)
    const dot = (h) => (/[.,;:?!]$/.test(h.replace(/<[^>]*>/g, "").trim()) ? h : h + "."), end = (h) => (art ? dot(h) : h);
    const notes = (this.cls === "amsart" && m.date && !this.titling() ? "<div><i>Date</i>: " + end(m.date) + "</div>" : "") +
      (m.subjclass ? "<div><i>" + m.subjclass.year + " Mathematics Subject Classification.</i> " + end(m.subjclass.h) + "</div>" : "") + (m.keywords ? "<div><i>Key words and phrases.</i> " + end(m.keywords) + "</div>" : "") +
      this.thanksOrder(m).map(([k, n]) => !m.thanks[k] ? "" : "<div>" + (ams || !n ? "" : this.noteSym(n) + " ") + (ams ? dot(m.thanks[k]) : m.thanks[k]) + "</div>").join("");
    return notes ? '<div class="thanks">' + notes + "</div>" : "";
  }
  // (a \thanks's mark: a symbol, or a number on a title page of its own, in beamer and in tufte's)
  noteSym(n) { return this.titlePage() || NUM_NOTES.test(this.cls) ? String(n) : fnsym(n); }
  thanksMark(k, m) { for (const [j, n] of this.thanksOrder(m)) if (j === k) return this.noteSym(n); return ""; }



  run(events, I) {
    this.I = I;
    this.sageItems = []; this.sageStates = (this.opts.sage && Array.isArray(this.opts.sage.states)) ? this.opts.sage.states : [];
    this.sageShown = new Set(); this.mathFails = []; this.mathStale = false; Z?.on();
    const nodes = this.nodes = buildTree(events, this.sageItems);
    // (saved results, `sagebrush latex run`'s file: item n's counts while it and every item before it are the code that
    //  was run, the code running in order in one session; sagetex.mjs savedStates)
    if (this.opts.sage && Array.isArray(this.opts.sage.saved)) this.sageStates = savedStates(this.sageItems, this.opts.sage.saved);
    // preamble: definitions and metadata only (its text output is discarded)
    const di = nodes.findIndex((x) => x.t === "doc");
    const pre = di >= 0 ? nodes.slice(0, di) : [];
    const body = di >= 0 ? nodes.slice(di + 1) : nodes;
    const ctx = { st: { al: "" } };
    this.inPreamble = true; this.walk(pre, ctx, new Flow(false)); this.inPreamble = false;
    this.envEnds(body);
    // (KaTeX's cache is keyed by the macros' text, hashed: two 32-bit hashes and the length, so a macro whose body
    //  changes and keeps its length (a math \cite's [?] becoming [1]) isn't taken for the old one)
    this.macroSig = macroHash(Object.entries(this.macros).map(([k, v]) => k + "=" + v).join(";"));
    const flow = new Flow(false);
    // (the body's context: a fresh style, and what the preamble set that lasts (beamer's colours, engine/beamer.mjs))
    // (a page break in the body ends its page: the title's notes and the footnotes set so far go there, as LaTeX sets them
    //  at the page's foot)
    // (inside a minipage, a break leaves the page's footnotes where they are: they are the page's, not the minipage's)
    flow.onBreak = (f) => { if (!this.inMini) this.flushFootnotes(f); };
    this.walk(body, { st: { al: "" }, bcol: ctx.bcol, btpl: ctx.btpl }, flow);
    // (the AMS classes' author addresses: at the article's end, before the first page's notes and footnotes)
    if (this.ams() && this.meta.info?.length) flow.block(this.authorInfoHtml());
    this.flushFootnotes(flow);
    let chunks = flow.finish();
    this.chunkPos = chunks.map((_, k) => flow.rootPos[k] ?? -1);
    // SageTeX S1 (the correctness review S1E01-A3): an item the preview never showed (in an argument the renderer drops, the
    // preamble, ...) is never run: it becomes an error (so every later item is blocked), said once at the top
    // (a title field's items are shown if the title block is printed (a \maketitle or \titlepage chunk) and has that
    //  field, as titleHtml writes it)
    // eslint-disable-next-line no-control-regex
    const titles = [...chunks.join("").matchAll(/\u0001TITLE(\d+)\u0002/g)].map((x) => this.titles[+x[1]]).filter((m) => this.hasTitle(m));
    for (const m of titles) {
      for (const f of FIELDS) if (m[f] || m[f] === null) for (const k of m.sage[f]) this.sageShown.add(k);
      this.showNotes(m);
    }
    // (and those beamer's furniture shows: engine/beamer.mjs)
    if (this.furnishShown) this.furnishShown();
    // resolve references, the table of contents and the title block
    // (the AMS classes' abstracts written before \maketitle: in the title block when it is printed, else where written;
    //  the authors' addresses at the end)
    const titled = titles.length > 0;
    this.absInTitle = titled ? (this.abstracts || []).join("") : "";
    // eslint-disable-next-line no-control-regex
    const toc = this.tocHtml(), marks = (h, f) => h.replace(/\ufdd0(\d+)\ufdd0/g, (_, k) => f(+k)), title = (m) => (titles.includes(m) ? marks(this.titleHtml(m), (k) => this.thanksMark(k, m)) : "");
    // (a \ref to a title's note: its mark in the last title that prints it, as the .aux's last \newlabel counts)
    const mark = new Map(); for (const m of this.titles.length ? this.titles : [this.meta]) for (const [k, n] of this.thanksOrder(m)) mark.set(k, this.noteSym(n));
    // eslint-disable-next-line no-control-regex
    chunks = chunks.map((c) => marks(c.replace(/\u0001A(\d+)\u0002/g, (_, k) => (titled ? "" : this.abstracts[+k])).replace(/\u0001TOC\u0002/g, () => toc).replace(/\u0001TITLE(\d+)\u0002/g, (_, k) => title(this.titles[+k])).replace(/\u0001TN(\d+)\u0002/g, (_, k) => (titled ? this.titleNotes(this.titles[+k]) : "")).replace(/\u0001R(\d+)\u0002/g, (_, k) => this.resolveRef(this.refs[+k], false)), (k) => mark.get(k) ?? "")
      // (beamer's headline (h), footline (f) or sidebar (s) of frame k: engine/beamer.mjs, once every section is known)
      .replace(/\u0001B([hfsp])(\d+)\u0002/g, (_, w, k) => this.furnish(w, +k)).replace(/\u0001RC\u0002/g, () => (this.ruleCol ? this.ruleCol() : "")));
    // (last: a citation shows a natbib label's items, natbib.mjs; none is left out)
    const hidden = this.sageItems.filter((it, k) => !this.sageShown.has(k));
    for (const it of hidden) if (!it.err) it.err = "hidden";
    if (hidden.length) this.chunkPos.unshift(-1);
    if (hidden.length) chunks.unshift('<div class="sagestate"><span class="sagechip s-error">' + esc(hidden.length + (hidden.some(isNonSage) ? " code item" : " Sage code item") + (hidden.length === 1 ? "" : "s") + " can't be run: " + whyRejected({ err: "hidden" })) + "</span></div>");
    return chunks;
  }
}

// ------------------------------------------------------------------ commands
const st1 = (fn) => function (nodes, i, ctx, flow) {   // a style command with one argument
  const [a, j] = this.arg(nodes, i);
  const c2 = Object.assign({}, ctx, { st: Object.assign({}, ctx.st) }); fn(c2.st);
  this.walk(a, c2, flow); return j;
};
const decl = (fn) => function (nodes, i, ctx) { fn(ctx.st); return i; };
const box = (render) => function (nodes, i, ctx, flow) { return render.call(this, nodes, i, ctx, flow); };
const CMDS = {
  textbf: st1((s) => { s.b = true; }), textit: st1((s) => { s.i = true; }), textsl: st1((s) => { s.sl = true; }), textsc: st1((s) => { s.sc = true; }),
  texttt: st1((s) => { s.f = "tt"; }), textsf: st1((s) => { s.f = "sf"; }), textrm: st1((s) => { s.f = ""; }), textup: st1((s) => { s.i = false; s.sl = false; }),
  textmd: st1((s) => { s.b = false; }), textnormal: st1((s) => { s.f = ""; s.b = false; s.i = false; s.sl = false; s.sc = false; }),
  emph: st1((s) => { s.i = !s.i; }), underline: st1((s) => { s.u = true; }), uline: st1((s) => { s.u = true; }), ul: st1((s) => { s.u = true; }),
  sout: st1((s) => { s.st = true; }), st: st1((s) => { s.st = true; }), hl: st1((s) => { s.u = true; }), mbox: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="mbox">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; },
  bfseries: decl((s) => { s.b = true; }), itshape: decl((s) => { s.i = true; }), slshape: decl((s) => { s.sl = true; }), scshape: decl((s) => { s.sc = true; }),
  upshape: decl((s) => { s.i = false; s.sl = false; }), mdseries: decl((s) => { s.b = false; }), ttfamily: decl((s) => { s.f = "tt"; }), sffamily: decl((s) => { s.f = "sf"; }),
  rmfamily: decl((s) => { s.f = ""; }), normalfont: decl((s) => { s.f = ""; s.b = false; s.i = false; s.sl = false; s.sc = false; }),
  bf: decl((s) => { s.b = true; s.i = false; s.f = ""; }), it: decl((s) => { s.i = true; s.b = false; }), sl: decl((s) => { s.sl = true; }), sc: decl((s) => { s.sc = true; }),
  tt: decl((s) => { s.f = "tt"; }), sf: decl((s) => { s.f = "sf"; }), rm: decl((s) => { s.f = ""; s.b = false; s.i = false; }), em: decl((s) => { s.i = !s.i; }),
  centering: decl((s) => { s.al = "c"; }), raggedright: decl((s) => { s.al = "l"; }), raggedleft: decl((s) => { s.al = "r"; }),
  textsuperscript: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html("<sup>" + this.inline(a, this.innerCtx(ctx)) + "</sup>", ctx.st); return j; },
  textsubscript: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html("<sub>" + this.inline(a, this.innerCtx(ctx)) + "</sub>", ctx.st); return j; },
  "\\": function (nodes, i, ctx, flow) { let [, j] = this.star(nodes, i); const [o, j2] = this.opt(nodes, j); flow.html("<br>" + (o ? '<span class="vsp" style="height:' + (cssDim(this.str(o)) || "0") + '"></span>' : ""), ctx.st); return o ? j2 : j; },
  newline: function (nodes, i, ctx, flow) { flow.html("<br>", ctx.st); return i; },
  linebreak: function (nodes, i, ctx, flow) { const [, j] = this.opt(nodes, i); flow.html("<br>", ctx.st); return j; },
  noindent: function (nodes, i, ctx, flow) { flow.par(); flow.noindent = true; return i; },
  item: function (nodes, i) { const [, j] = this.opt(nodes, i); return j; },
  LaTeX: function (nodes, i, ctx, flow) { flow.html('<span class="latex">L<span class="a">a</span>T<span class="e">e</span>X</span>', ctx.st); return i; },
  LaTeXe: function (nodes, i, ctx, flow) { flow.html('<span class="latex">L<span class="a">a</span>T<span class="e">e</span>X&thinsp;2<sub>&epsilon;</sub></span>', ctx.st); return i; },
  TeX: function (nodes, i, ctx, flow) { flow.html('<span class="latex">T<span class="e">e</span>X</span>', ctx.st); return i; },
  BibTeX: function (nodes, i, ctx, flow) { flow.html('<span class="sc">Bib</span><span class="latex">T<span class="e">e</span>X</span>', ctx.st); return i; },
  // (\title[short]{long} and \author[short]{long} in the AMS classes, amsart's: the short form is for running heads,
  //  not shown. In the article class TeX reads the [ as the argument, as here; this handling is the AMS classes' only)
  title: function (nodes, i, ctx) { const [, j0] = this.amsShort(nodes, i); const [a, j] = this.arg(nodes, j0); this.field("title", a, ctx); return j; },
  author: function (nodes, i, ctx) {
    const [, j0] = this.amsShort(nodes, i);
    const [a, j] = this.arg(nodes, j0);
    const parts = [[]]; for (const x of a) { if (this.csName(x) === "and") parts.push([]); else parts[parts.length - 1].push(x); }
    let hs, keys;
    this.fieldThanks("author", () => { [hs, keys] = this.captured(() => parts.map((p) => '<span class="auth">' + this.inline(p, ctx) + "</span>")); }, this.ams() && !!this.meta.author);
    const h = hs.join("");
    // (in the AMS classes each \author adds one, as amsart's do, and each \and's part is one too; in the article class the
    //  last one is the author, as TeX's is)
    if (this.ams() && this.meta.author) { this.meta.author += h; this.meta.authors = this.meta.authors.concat(hs); this.metaSage.author = [...this.metaSage.author, ...keys]; }
    else { this.meta.author = h; this.meta.authors = hs; this.metaSage.author = keys; }
    this.meta.authN = (this.ams() ? this.meta.authN ?? 0 : 0) + 1;
    return j;
  },
  // (amsart's author data: printed at the article's end, by the author it follows; \keywords and \subjclass, the
  //  first page's notes)
  address: function (nodes, i, ctx) { return this.authorInfo(nodes, i, ctx, "address"); },
  curraddr: function (nodes, i, ctx) { return this.authorInfo(nodes, i, ctx, "curraddr"); },
  email: function (nodes, i, ctx) { return this.authorInfo(nodes, i, ctx, "email"); },
  urladdr: function (nodes, i, ctx) { return this.authorInfo(nodes, i, ctx, "urladdr"); },
  keywords: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); this.lateWords("Keywords:", a, ctx, flow, (h) => { this.meta.keywords = h; }); return j; },
  subjclass: function (nodes, i, ctx, flow) {
    const [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0), year = o ? esc(this.str(o).trim()) : "2020";
    this.lateWords("Mathematics Subject Classification (" + year + "):", a, ctx, flow, (h) => { this.meta.subjclass = { year, h }; }); return j;
  },
  date: function (nodes, i, ctx) { const [a, j] = this.arg(nodes, i); this.field("date", a, ctx); return j; },
  // (the title page (report, book, amsbook, or the titlepage option; not with notitlepage): the title's notes and the
  //  footnotes so far at its foot, then a page of its own, the text starting on the next, in its first column)
  // (a title page starts a page and ends it: what came before it is on the page before. Its notes, \thanks, are at its
  //  foot; in the AMS classes at the start of the page after it, ahead of the text, as amsbook's pdfLaTeX pages have them)
  maketitle: function (nodes, i, ctx, flow) {
    // (in the preamble it is an argument of a command that isn't run here, \patchcmd{\maketitle}...: no title is printed)
    if (this.inPreamble) return i;
    // (a second one: none where the first ends them, IEEEtran's and proc's too; elsewhere its title on a page of its own)
    if (this.titleOff() || (this.titleSeen && !this.titling() && /^(IEEEtran|proc)$/.test(this.cls))) return i;
    const tp = this.titlePage() && !flow.inline;
    const again = this.titleSeen && !flow.inline && this.cls !== "beamer", koma = this.cls === "scrartcl" && !tp && !this.titling(), base = koma || /^(llncs|paper)$/.test(this.cls) ? 0 : this.ctr.footnote;
    // (scrartcl's: the notes given outside the fields since the title before are at the foot of the page it ends)
    if (again && koma) {
      const l = { ...this.meta, from: this.tkFrom, tf: {} }; this.showNotes(l);
      for (const [k, n] of this.thanksOrder(l)) this.fnotes.push({ k: fnsym(n), id: this.nid("fn"), html: l.thanks[k] });
      this.tkFrom = this.meta.thanks.length;
    }
    if (tp || again) { flow.pageBreak(); this.col = 1; }
    this.titleSeen = true; this.titleMark(flow, base);
    if (tp) {
      if (this.ams()) { this.tnHold = true; flow.pageBreak(); this.tnHold = false; this.titleNotesHere(flow); }
      else { this.titleNotesHere(flow); flow.pageBreak(); }
      this.col = 1;
    }
    return i;
  },
  titlepage: function (nodes, i, ctx, flow) { this.titleMark(flow); return i; },   // (beamer's title frame)
  alert: function (nodes, i, ctx, flow) { const j0 = this.spec(nodes, i); const [a, j] = this.arg(nodes, j0); flow.html('<span class="alert">' + this.inline(a, this.innerCtx(ctx, true)) + "</span>", ctx.st); return j; },
  structure: function (nodes, i, ctx, flow) { const j0 = this.spec(nodes, i); const [a, j] = this.arg(nodes, j0); flow.html('<span class="structure">' + this.inline(a, this.innerCtx(ctx, true)) + "</span>", ctx.st); return j; },
  note: function (nodes, i) { const j0 = this.spec(nodes, i); const [, j1] = this.opt(nodes, j0); const [, j] = this.arg(nodes, j1); return j; },
  institute: function (nodes, i, ctx) { const [, j0] = this.opt(nodes, i); const [a, j] = this.arg(nodes, j0); this.field("institute", a, ctx); return j; },
  tableofcontents: function (nodes, i, ctx, flow) { flow.block("\u0001TOC\u0002"); return i; },
  // (\begingroup ... \endgroup: a group as braces are: what is set in it (the style, beamer's colours and templates) is
  //  restored at its end)
  begingroup: function (nodes, i, ctx) { (this.semi ??= []).push({ ctx, st: Object.assign({}, ctx.st), bcol: ctx.bcol, btpl: ctx.btpl, target: this.target }); return i; },
  endgroup: function (nodes, i, ctx) {
    const g = this.semi?.pop();
    if (g) this.groupTarget(g.target);
    if (g && g.ctx === ctx) { for (const k of Object.keys(ctx.st)) delete ctx.st[k]; Object.assign(ctx.st, g.st); ctx.bcol = g.bcol; ctx.btpl = g.btpl; }
    return i;
  },
  appendix: function (nodes, i) {
    // (LaTeX's \appendix sets \thesection (\thechapter in a book) to \Alph: the machine marks that format, globally, so a
    //  group's end gives it back, not the one before \appendix)
    this.appendix = true; if (this.book) this.ctr.chapter = 0; else if (this.cls !== "beamer") this.ctr.section = 0; return i; },
  url: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); const u = this.str(a).replace(/\\([#%&_~$])/g, "$1"); const s = safeUrl(u); flow.html(s ? '<a class="url" href="' + esc(s) + '" target="_blank" rel="noopener noreferrer">' + esc(u) + "</a>" : '<span class="url">' + esc(u) + "</span>", ctx.st); return j; },
  nolinkurl: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="url">' + esc(this.str(a)) + "</span>", ctx.st); return j; },
  // hyperref's \hyperlink{name}{text} (a link to \hypertarget{name}{text}'s text; the kernel's \MakeLinkTarget*{name} a
  // target with no text): their names read before expansion by the machine (demo-machine.mjs), passed as sb@ ones
  "sb@hyperlink": function (nodes, i, ctx, flow) { return CMDS.hyperlink.call(this, nodes, i, ctx, flow); },
  "sb@hypertarget": function (nodes, i, ctx, flow) { return CMDS.hypertarget.call(this, nodes, i, ctx, flow); },
  hyperlink: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); const [b, j2] = this.arg(nodes, j); flow.html('<a class="ref" href="#' + htId(this.str(a)) + '">' + this.inline(b, this.innerCtx(ctx)) + "</a>", ctx.st); return j2; },
  hypertarget: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); const [b, j2] = this.arg(nodes, j); flow.html(this.htTarget(this.str(a)) + this.inline(b, this.innerCtx(ctx)), ctx.st); return j2; },
  href: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); const [b, j2] = this.arg(nodes, j); const s = safeUrl(this.str(a).replace(/\\([#%&_~$])/g, "$1")); const inner = this.inline(b, this.innerCtx(ctx)); flow.html(s ? '<a href="' + esc(s) + '" target="_blank" rel="noopener noreferrer">' + inner + "</a>" : inner, ctx.st); return j2; },
  hyperref: function (nodes, i, ctx, flow) { const [, j] = this.opt(nodes, i); const [b, j2] = this.arg(nodes, j); flow.html(this.inline(b, this.innerCtx(ctx)), ctx.st); return j2; },
  texorpdfstring: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); const [, j2] = this.arg(nodes, j); this.walk(a, ctx, flow); return j2; },
  ensuremath: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html(this.math(this.mathStr(a), false), ctx.st); return j; },
  fbox: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="tex-fbox">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; },
  frame: function (nodes, i, ctx, flow) {
    if (this.cls === "beamer" && beamer) { const [a, j] = this.arg(nodes, this.opt(nodes, this.spec(nodes, i))[1]); this.frame(a, ctx, flow); return j; } const [a, j] = this.arg(nodes, i); flow.html('<span class="tex-fbox frame">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; },
  shadowbox: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="tex-fbox shadow">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; },
  doublebox: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="tex-fbox double">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; },
  ovalbox: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="tex-fbox oval">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; },
  Ovalbox: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="tex-fbox oval">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; },
  makebox: box(function (nodes, i, ctx, flow) { return this.makebox(nodes, i, ctx, flow, false); }),
  // saved boxes (the correctness review's digest, gap 3: they were dropped, silently): \sbox{\name}{text}, \savebox{\name}[width][pos]{text}
  // (as \makebox), and lrbox (the environments) kept, and \usebox{\name} shows the box; one never saved shows nothing,
  // as TeX's empty box, and check says so
  sbox: function (nodes, i, ctx) { const [a, j0] = this.arg(nodes, i), [b, j] = this.arg(nodes, j0); this.saveBox(a, () => this.inline(b, ctx)); return j; },
  savebox: function (nodes, i, ctx) { const [a, j0] = this.arg(nodes, i); let j = j0; this.saveBox(a, () => { const f = new Flow(true); j = this.makebox(nodes, j0, ctx, f, false); return f.inlineHtml(); }); return j; },
  usebox: function (nodes, i, ctx, flow) {
    const [a, j] = this.arg(nodes, i), b = this.boxes.get(this.boxName(a));
    if (!b) { this.problem("box", "\\usebox of a box not saved: " + this.boxName(a)); return j; }
    // (every copy within one budget, BOX_MAX, checked before it's made: a box copied into a box, again and again, would
    //  double each time (the correctness review, BOX653-EXPAND-1); its SageTeX items too, each once in the box (a box doubled into itself
    //  with no HTML still doubled them, BOX653-EXPAND-1's residual); past it, left out, said once)
    const cost = boxCost(b);
    if (!fitsBoxes(this.boxUsed, cost)) { if (!this.boxOver) { this.boxOver = true; this.problems.push({ kind: "box", name: "saved boxes left out from here on: over the budget for their copies", at: this.lastPos }); } return j; }
    this.boxUsed += cost;
    // (its SageTeX seen as where it's used is: shown in the body, held in a field or another box until those are, never
    //  in the preamble (the hardening review, BOX653-SAGE-CAPTURE-1))
    for (const k of b.keys) this.sageSeen(k);
    flow.html(b.h, ctx.st); return j;
  },
  framebox: box(function (nodes, i, ctx, flow) { return this.makebox(nodes, i, ctx, flow, true); }),
  parbox: function (nodes, i, ctx, flow) {
    let j = i, o, pos = "c", h = null, ipos = null;
    [o, j] = this.opt(nodes, j); if (o) pos = this.str(o).trim()[0] || "c";
    [o, j] = this.opt(nodes, j); if (o) h = cssDim(this.str(o));
    [o, j] = this.opt(nodes, j); if (o) ipos = this.str(o).trim()[0] || null;
    const [w, j2] = this.arg(nodes, j); const [a, j3] = this.arg(nodes, j2);
    const width = cssDim(this.str(w)) || "auto";
    const f = new Flow(false); this.walk(a, Object.assign({}, ctx, { st: Object.assign({}, ctx.st, { al: "" }) }), f);
    const inner = f.finish().join("");
    const ip = ipos || pos;
    flow.html('<span class="parbox va-' + esc(pos === "m" ? "c" : pos) + '" style="width:' + width + (h ? ";height:" + h : "") + '"><span class="pbin ip-' + esc(ip === "m" ? "c" : ip) + '">' + inner + "</span></span>", ctx.st);
    return j3;
  },
  raisebox: function (nodes, i, ctx, flow) { const [d, j] = this.arg(nodes, i); let j2 = j, o; [o, j2] = this.opt(nodes, j2); [o, j2] = this.opt(nodes, j2); void o; const [a, j3] = this.arg(nodes, j2); flow.html('<span style="display:inline-block;position:relative;bottom:' + (cssDim(this.str(d)) || "0") + '">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j3; },
  phantom: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="phantom">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; },
  hphantom: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="phantom hph">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; },
  vphantom: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="phantom vph">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; },
  smash: function (nodes, i, ctx, flow) { const [, j0] = this.opt(nodes, i); const [a, j] = this.arg(nodes, j0); flow.html('<span class="smash">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; },
  llap: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="tex-llap"><span>' + this.inline(a, this.innerCtx(ctx)) + "</span></span>", ctx.st); return j; },
  rlap: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="tex-rlap"><span>' + this.inline(a, this.innerCtx(ctx)) + "</span></span>", ctx.st); return j; },
  marginpar: function (nodes, i, ctx, flow) { const [, j0] = this.opt(nodes, i); const [a, j] = this.arg(nodes, j0); flow.html('<span class="marginpar">' + this.inline(a, Object.assign({}, ctx, { st: { al: "" } })) + "</span>", ctx.st); return j; },
  todo: function (nodes, i, ctx, flow) { const [, j0] = this.opt(nodes, i); const [a, j] = this.arg(nodes, j0); flow.html('<span class="marginpar todo">' + this.inline(a, Object.assign({}, ctx, { st: { al: "" } })) + "</span>", ctx.st); return j; },
  hspace: function (nodes, i, ctx, flow) { const [, j0] = this.star(nodes, i); const [a, j] = this.arg(nodes, j0); const w = cssDim(this.str(a)); this.unknownLength(a, w); flow.html('<span class="hsp" style="width:' + (w || "0") + '"></span>', ctx.st); return j; },
  vspace: function (nodes, i, ctx, flow) { const [, j0] = this.star(nodes, i); const [a, j] = this.arg(nodes, j0); const h = cssDim(this.str(a)); this.unknownLength(a, h); flow.block('<div class="vsp" style="height:' + (h && !h.startsWith("-") ? h : "0") + '"></div>'); return j; },
  vskip: function (nodes, i, ctx, flow) { const [d, j] = this.dimen(nodes, i); flow.block('<div class="vsp" style="height:' + (cssDim(d) || "0") + '"></div>'); return j; },
  hskip: function (nodes, i, ctx, flow) { const [d, j] = this.dimen(nodes, i); flow.html('<span class="hsp" style="width:' + (cssDim(d) || "0") + '"></span>', ctx.st); return j; },
  kern: function (nodes, i, ctx, flow) { const [d, j] = this.dimen(nodes, i, false); flow.html('<span class="hsp" style="width:' + (cssDim(d) || "0") + '"></span>', ctx.st); return j; },
  bigskip: function (nodes, i, ctx, flow) { flow.block('<div class="vsp" style="height:1em"></div>'); return i; },
  medskip: function (nodes, i, ctx, flow) { flow.block('<div class="vsp" style="height:.5em"></div>'); return i; },
  smallskip: function (nodes, i, ctx, flow) { flow.block('<div class="vsp" style="height:.25em"></div>'); return i; },
  bigbreak: function (nodes, i, ctx, flow) { flow.block('<div class="vsp" style="height:1em"></div>'); return i; },
  medbreak: function (nodes, i, ctx, flow) { flow.block('<div class="vsp" style="height:.5em"></div>'); return i; },
  smallbreak: function (nodes, i, ctx, flow) { flow.block('<div class="vsp" style="height:.25em"></div>'); return i; },
  hrule: function (nodes, i, ctx, flow) { flow.block("<hr>"); return i; },
  // (a page break, as TeX's (Codex W05: it was ignored): printed (and in a PDF) the page ends there; in the preview, a
  //  line where it does. \newpage, \clearpage: the paragraph ends, then the page. \pagebreak in a paragraph: the page
  //  breaks after it, the paragraph kept whole (TeX: after its line); [n] below 4 is only a hint: nothing. Within an
  //  inline flow (a box): nothing. A beamer frame's: none (style.ts))
  // (amsthm's \qedhere in a proof's text or list: the end-of-proof symbol here, not again at the proof's end; outside a
  //  proof, nothing. In math: math())
  qedhere: function (nodes, i, ctx, flow) { if (this.qed && !this.qed.here) { this.qed.here = true; flow.html(this.qed.symbol, ctx.st); } return i; },
  // (an explicit page break: the page's footnotes are set first by the flow's break (onBreak), as TeX sets them)
  // (in two columns (the class's twocolumn option, or \twocolumn), \newpage ends the column: the first column's, the
  //  paragraph and its footnotes only; the second's, the page. \clearpage, \onecolumn and \twocolumn end the page, the next starting in
  //  its first column)
  newpage: function (nodes, i, ctx, flow) {
    if (flow.inline) return i;
    const two = this.twocol ?? /(^|,)\s*twocolumn\s*(,|$)/.test(this.clsOpt || "");
    if (two && (this.col ?? 1) === 1) { this.col = 2; flow.par(); flow.onBreak?.(flow); } else { this.col = 1; flow.pageBreak(); }
    return i;
  },
  onecolumn: function (nodes, i, ctx, flow) { if (!flow.inline) { flow.pageBreak(); this.twocol = false; this.col = 1; } return i; },
  // (\twocolumn[text]: the text drawn across the page at its top, before the columns, as a two-column paper's
  //  \twocolumn[\maketitle] gives its title and authors)
  //  ... in a group of its own (its \centering, \Large, \bfseries end with it) and a paragraph of its own, as TeX
  //  typesets the argument)
  twocolumn: function (nodes, i, ctx, flow) {
    const [o, j] = this.opt(nodes, i);
    if (!flow.inline) { flow.pageBreak(); this.twocol = true; this.col = 1; }
    if (o) { const t0 = this.target; this.walk(o, Object.assign({}, ctx, { st: Object.assign({}, ctx.st) }), flow); this.groupTarget(t0); if (!flow.inline) flow.par(); }
    return j;
  },
  clearpage: function (nodes, i, ctx, flow) { if (!flow.inline) { flow.pageBreak(); this.col = 1; } return i; },
  cleardoublepage: function (nodes, i, ctx, flow) { if (!flow.inline) flow.pageBreak(); return i; },
  pagebreak: function (nodes, i, ctx, flow) {
    const [a, j] = this.opt(nodes, i);
    if ((a ? this.str(a).trim() : "4") !== "4" || flow.inline) return j;
    if (flow.runs) flow.pgAfter = true; else flow.pageBreak();
    return j;
  },
  rule: function (nodes, i, ctx, flow) { const [, j0] = this.opt(nodes, i); const [w, j1] = this.arg(nodes, j0); const [h, j2] = this.arg(nodes, j1); flow.html('<span class="rule" style="width:' + (cssDim(this.str(w)) || "0") + ";height:" + (cssDim(this.str(h)) || "0") + '"></span>', ctx.st); return j2; },
  symbol: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); const c = this.charCode(this.str(a)); if (c !== null) flow.text(String.fromCodePoint(c), ctx.st); return j; },
  char: function (nodes, i, ctx, flow) { let s = "", j = i + 1; while (j < nodes.length && nodes[j].t === "x" && !isCs(nodes[j].v) && catOf(nodes[j].v) !== CAT.SPACE && /["'`0-9A-Fa-f]/.test(String.fromCodePoint(codeOf(nodes[j].v)))) { s += String.fromCodePoint(codeOf(nodes[j].v)); j++; } if (this.isSp(nodes[j])) j++; const c = this.charCode(s); if (c !== null) flow.text(String.fromCodePoint(c), ctx.st); return j - 1; },
  color: function (nodes, i, ctx) { const [o, j0] = this.opt(nodes, i); const [a, j] = this.arg(nodes, j0); const c = this.colorOf(this.str(a).trim(), o ? this.str(o) : null); if (c) ctx.st.color = c; return j; },
  textcolor: function (nodes, i, ctx, flow) { const [o, j0] = this.opt(nodes, i); const [a, j] = this.arg(nodes, j0); const [b, j2] = this.arg(nodes, j); const c = this.colorOf(this.str(a).trim(), o ? this.str(o) : null); const c2 = Object.assign({}, ctx, { st: Object.assign({}, ctx.st, c ? { color: c } : {}) }); this.walk(b, c2, flow); return j2; },
  colorbox: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); const [b, j2] = this.arg(nodes, j); const c = this.colorOf(this.str(a).trim(), null); flow.html('<span class="cbox"' + (c ? ' style="background:' + c + '"' : "") + ">" + this.inline(b, this.innerCtx(ctx)) + "</span>", ctx.st); return j2; },
  // (TikZ's styles for the document's pictures, kept for tikz.mjs; at most TIKZ_LIMITS.TIKZSET bytes of them, in UTF-8)
  tikzset: function (nodes, i) { const [a, j] = this.arg(nodes, i); const t = this.str(a); const n = (this.tikzStyles ? this.tikzBytes + 1 : 0) + utf8Len(t); if (n <= TIKZ_LIMITS.TIKZSET) { this.tikzStyles = (this.tikzStyles ? this.tikzStyles + "," : "") + t; this.tikzBytes = n; } else this.problem("not-rendered", "\\tikzset past " + TIKZ_LIMITS.TIKZSET / 1024 + " KiB"); return j; },
  definecolor: function (nodes, i) { const [a, j] = this.arg(nodes, i); const [m, j2] = this.arg(nodes, j); const [v, j3] = this.arg(nodes, j2); const c = this.parseColor(this.str(m).trim(), this.str(v)); if (c) this.colors[this.str(a).trim()] = c; return j3; },
  newtheorem: function (nodes, i, ctx) {
    const [star, j0] = this.star(nodes, i);
    const [a, j1] = this.arg(nodes, j0); const [sh, j2] = this.opt(nodes, j1); const [t, j3] = this.arg(nodes, sh ? j2 : j1); const [w, j4] = this.opt(nodes, j3);
    const name = this.str(a).trim();
    this.thms[name] = { title: this.str(t).trim().replace(/[{}\\]/g, ""), shared: sh ? this.str(sh).trim() : null, within: w ? this.str(w).trim() : null, style: this.thmStyle, star };
    void ctx; return w ? j4 : j3;
  },
  theoremstyle: function (nodes, i) { const [a, j] = this.arg(nodes, i); const s = this.str(a).trim(); this.thmStyle = s === "definition" ? "definition" : s === "remark" ? "remark" : "plain"; return j; },
  numberwithin: function (nodes, i) { const [a, j] = this.arg(nodes, i); const [b, j2] = this.arg(nodes, j); if (this.str(a).trim() === "equation") this.eqWithin = this.str(b).trim(); return j2; },
  DeclareMathOperator: function (nodes, i) {
    const [star, j0] = this.star(nodes, i); const [a, j1] = this.arg(nodes, j0); const [b, j2] = this.arg(nodes, j1);
    const cs = this.str(a).trim(), sink = [], prev = this.citeSink;
    this.citeSink = sink;
    try { if (/^\\[A-Za-z]+$/.test(cs)) this.macros[cs] = "\\operatorname" + (star ? "*" : "") + "{" + this.mathStr(b) + "}"; } finally { this.citeSink = prev; }
    if (sink.length && /^\\[A-Za-z]+$/.test(cs)) (this.opCites ??= Object.create(null))[cs.slice(1)] = sink;
    return j2;
  },
  setlength: function (nodes, i) { const [a, j] = this.arg(nodes, i); const [b, j2] = this.arg(nodes, j); if (this.str(a).trim() === "\\unitlength") { const v = dimPt(this.str(b)); if (v) this.unitlength = v; } return j2; },
  linethickness: function (nodes, i) { const [, j] = this.arg(nodes, i); return j; },
  thicklines: function (nodes, i) { return i; }, thinlines: function (nodes, i) { return i; },
  includegraphics: function (nodes, i, ctx, flow) {
    const [, j0] = this.star(nodes, i); const [o, j1] = this.opt(nodes, j0); const [a, j2] = this.arg(nodes, o ? j1 : j0);
    const name = this.str(a).trim(); const opts = o ? this.str(o) : "";
    let style = "";
    const wm = /width\s*=\s*([^,]+)/.exec(opts); const hm = /height\s*=\s*([^,]+)/.exec(opts); const sm = /scale\s*=\s*([0-9.]+)/.exec(opts);
    if (wm) { const d = cssDim(wm[1]); if (d) style += "width:" + d + ";"; }
    else if (hm) { const d = cssDim(hm[1]); if (d) style += "height:" + (d.endsWith("vh") ? (parseFloat(d) / 2).toFixed(1) + "vh" : d) + ";"; }
    else if (sm) style += "width:" + Math.min(100, parseFloat(sm[1]) * 50).toFixed(0) + "%;";
    // (the site: the page resolves each name as written, and gives a blob: URL or a reason; recorded for it here)
    if (this.imageRefs.size < 256) this.imageRefs.add(name);
    const key = name.replace(/\.(pdf|png|jpe?g|eps|gif|svg)$/i, "");
    const v = Object.hasOwn(this.images, name) ? this.images[name] : Object.hasOwn(this.images, key) ? this.images[key] : null;
    if (typeof v === "string") {
      // (the self-contained CLI export may name a placement separately, with its source position; the page uses v)
      const url = typeof this.opts.imageUrl === "function" ? this.opts.imageUrl(v, this.where()) : v;
      flow.html('<img class="graphic" src="' + esc(url) + '" alt="' + esc(name) + '"' + (style ? ' style="' + style + '"' : "") + ">", ctx.st);
    }
    else flow.html('<span class="imgph"' + (style ? ' style="' + style + '"' : "") + ">[image: " + esc(name) + (v && typeof v.why === "string" ? ": " + esc(v.why) : "") + "]</span>", ctx.st);
    return j2;
  },
  bibliography: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.block('<div class="placeholder">[bibliography from ' + esc(this.str(a)) + ".bib: BibTeX is not run]</div>"); return j; },
  printindex: function (nodes, i, ctx, flow) { flow.block('<div class="placeholder">[index: not generated in this prototype]</div>'); return i; },
  includepdf: function (nodes, i, ctx, flow) { const [, j0] = this.opt(nodes, i); const [a, j] = this.arg(nodes, j0); flow.block('<div class="placeholder">[included PDF: ' + esc(this.str(a)) + "]</div>"); return j; },
  bibnote: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); this.footnote({ kids: a }, ctx, flow); return j; },
  nocite: function (nodes, i) { const [a, j] = this.arg(nodes, i); this.cited(null, this.str(a)); return j; },
  // (in a title's field the next of the title's marks, without a note)
  // (\footnotemark[n]: that number, in a title's field as its notes are marked, and nothing counted; without it a note's
  //  mark in a title's field, the next footnote's number elsewhere)
  footnotemark: function (nodes, i, ctx, flow) {
    const [o, j] = this.opt(nodes, i), t = o && this.str(o).trim(), n = /^\+?\d+$/.test(t) ? +t : null, tf = this.inTF && !this.fm;
    if (tf && !o) this.sec({ cmd: "thanks", kids: [] }, ctx, flow);
    else flow.html("<sup>" + (n === null ? this.ctr.footnote + 1 : tf ? this.noteSym(n) : n) + "</sup>", ctx.st);
    return j;
  },
  centerline: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.block('<div class="center"><div class="p al-c">' + this.inline(a, ctx) + "</div></div>"); return j; },
  bibitem: function (nodes, i) { const [, j0] = this.opt(nodes, i); const [, j] = this.arg(nodes, j0); return j; },
  begin: function (nodes, i) { return i; }, end: function (nodes, i) { return i; },
};
// (a title command after the title, in a class whose \maketitle ends them (titleOff): its words, set as text; the AMS
//  classes' \date still takes its own, and prints nothing)
for (const k of ["title", "author", "date", "keywords", "subjclass"]) { const f = CMDS[k]; CMDS[k] = function (nodes, i, ...a) { return this.titleOff() && !(k === "date" && this.ams()) ? i : f.call(this, nodes, i, ...a); }; }
// (\and where it isn't between authors: the word in the AMS classes, a dot in llncs's key words, a space after LaTeX's title)
CMDS.and = function (nodes, i, ctx, flow) { const off = this.titleOff(); if (this.inKw || off) flow.html(this.ams() ? " and " : off ? " " : " · ", ctx.st); else this.unk("and", flow, ctx.st); return i; };
Renderer.prototype.makebox = function (nodes, i, ctx, flow, framed) {
  let j = i, o, w = null, pos = "c";
  [o, j] = this.opt(nodes, j); if (o) w = cssDim(this.str(o));
  if (o) { const [p, j2] = this.opt(nodes, j); if (p) { pos = this.str(p).trim()[0] || "c"; j = j2; } }
  const [a, j3] = this.arg(nodes, j);
  const al = pos === "l" ? "left" : pos === "r" ? "right" : pos === "s" ? "justify" : "center";
  flow.html('<span class="' + (framed ? "tex-fbox mkbox" : "mkbox") + '" style="' + (w ? "width:" + w + ";" : "") + "text-align:" + al + '">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st);
  return j3;
};
// (a length register met in the text: an assignment, \textwidth=10pt or \parskip 4pt plus 1pt or \textwidth=\linewidth,
//  read whole and shown as nothing, as TeX shows nothing; a register alone, a command's argument the preview didn't
//  read, shows nothing too)
Renderer.prototype.lengthAssign = function (nodes, i) {
  // (TeX's <dimen>/<glue> read as TeX reads them: a number, then one unit keyword (so \textwidth=10pt\relax B keeps the
  //  B: the machine drops \relax), or a register, with "plus"/"minus" parts for glue)
  const ch = (k) => { const n = nodes[k]; return n && n.t === "x" && !isCs(n.v) ? String.fromCodePoint(codeOf(n.v)) : null; };
  const reg = (k) => { const n = nodes[k]; return n && n.t === "x" && isCs(n.v) && LENGTHS.has(this.I.name(n.v)); };
  const sp = (k) => { while (k < nodes.length && this.isSp(nodes[k])) k++; return k; };
  const word = (k, w) => { for (let q = 0; q < w.length; q++) if ((ch(k + q) || "").toLowerCase() !== w[q]) return -1; return k + w.length; };
  // (one amount from k: [index after it, or -1]; \dimexpr and \glueexpr read by their grammar, as the machine drops the
  //  \relax that ends one)
  const cs = (k, re) => { const n = nodes[k]; return !!n && n.t === "x" && isCs(n.v) && re.test(this.I.name(n.v)); };
  let deep = false, expr0 = false, open = false, glue0 = false;
  const amount = (k, d = 0) => {
    k = sp(k); while (ch(k) === "-" || ch(k) === "+") k = sp(k + 1);
    let digits = 0; while (/[0-9.,]/.test(ch(k) || "")) { k++; digits++; }
    k = sp(k);
    if (reg(k)) return k + 1;
    // (an expression's own \relax, which the expander now passes on, is its end: read with it, so the assignment goes
    //  on after it (\parskip=\dimexpr 2pt\relax plus 1pt), and an inner one's ends only that one)
    if (cs(k, /^(dimexpr|glueexpr)$/)) { expr0 = true; if (d === 0 && !digits && cs(k, /^glueexpr$/)) glue0 = true; const e = expr(k + 1, d + 1); if (e < 0) return e; const r = sp(e); if (cs(r, /^relax$/)) return r + 1; open = true; return e; }
    if (!digits) return -1;
    for (const u of ["filll", "fill", "fil", "true", "pt", "mm", "cm", "in", "em", "ex", "bp", "pc", "sp", "px", "dd", "cc", "mu"]) {
      const e = word(k, u); if (e < 0) continue;
      if (u === "true") { const k2 = sp(e); for (const v of ["pt", "mm", "cm", "in", "bp", "pc", "sp", "dd", "cc"]) { const e2 = word(k2, v); if (e2 >= 0) return this.isSp(nodes[e2]) ? e2 + 1 : e2; } return -1; }
      return this.isSp(nodes[e]) ? e + 1 : e;   // (TeX's <one optional space> after a unit)
    }
    return -1;
  };
  // (an expression: terms joined by + and -, each an amount or a (parenthesized) expression, times or over numbers)
  const num = (k) => { k = sp(k); while (ch(k) === "-" || ch(k) === "+") k = sp(k + 1); let d = 0; while (/[0-9.]/.test(ch(k) || "")) { k++; d++; } return d ? k : -1; };
  const expr = (k, depth) => {
    if (depth > EXPR_DEPTH) { deep = true; return -1; }
    for (;;) {
      k = sp(k);
      let e;
      if (ch(k) === "(") { e = expr(k + 1, depth + 1); if (e < 0) return -1; e = sp(e); if (ch(e) !== ")") return -1; e++; }
      else { e = amount(k, depth); if (e < 0) return -1; }
      // (a \glueexpr's terms are glue: their plus and minus parts read with them)
      for (const kw of ["plus", "minus"]) { const w = word(sp(e), kw); if (w < 0) continue; const e2 = amount(w, depth); if (e2 < 0) break; e = e2; }
      for (let q = sp(e); ch(q) === "*" || ch(q) === "/"; q = sp(e)) { e = num(q + 1); if (e < 0) return -1; }
      const q = sp(e); if (ch(q) === "+" || ch(q) === "-") { k = q + 1; continue; }
      return e;
    }
  };
  let j = sp(i + 1);
  const eq = ch(j) === "="; if (eq) j++;
  let e = amount(j);
  // (plus and minus parts after a dimen; a \glueexpr is a whole glue, its stretch its own, so none after it)
  if (e >= 0 && !glue0 && SKIPS.has(this.I.name(nodes[i].v))) for (const kw of ["plus", "minus"]) { const k = word(sp(e), kw); if (k < 0) continue; const e2 = amount(k); if (e2 < 0) break; e = e2; }
  // (an expression ended by its \relax is read exactly (the expander passes it on); one with no \relax after it, read
  //  by the grammar to where it stops, is said, as where TeX ends it may differ. Said once every amount is read)
  if (expr0 && open && !deep) this.problem("lengthexpr", this.I.name(nodes[i].v));
  if (deep) this.problem("expansion", "\\" + this.I.name(nodes[i].v) + ": a \\dimexpr or \\glueexpr nested more than " + EXPR_DEPTH + " deep, not read");
  if (e < 0) return eq ? j - 1 : i;
  return e - 1;
};
// (a length register given as an amount, \kern\parindent or \hspace{\parindent}: the preview doesn't keep registers'
//  values, so the register is said, as it was before such registers went quiet in the text, and the space is none)
// (\hspace{\parindent}, \vspace{-\baselineskip}: an amount the preview can't size, a register other than the widths
//  cssDim knows, said; a written amount it can't read stays as before)
Renderer.prototype.unknownLength = function (a, css) {
  if (css) return;
  const m = /^\s*[-+]?\s*(?:[0-9.]+\s*)?\\([A-Za-z]+)\s*$/.exec(this.str(a));
  if (m && LENGTHS.has(m[1])) this.problem("command", m[1]);
};
// (a TeX <dimen>, or with glue a <glue>, read from the nodes after i as TeX reads it: a sign, a number and a unit (true
//  allowed; fil, fill, filll in a stretch or shrink), or a number and a length register (.5\baselineskip), then for glue
//  one "plus" part and one "minus" part, in that order. It ends where the dimension ends, so what follows is text:
//  \vskip\z@ B (#13720), \kern0pt plus2 (a kern takes no stretch) and a second plus after a skip's are all text, and
//  \z@\@plus .5\baselineskip\@minus .25\baselineskip is one glue. -> [css amount or "", index of its last node]; a
//  register as the amount itself: said (the preview can't size it), its amount "")
Renderer.prototype.dimen = function (nodes, i, glue = true) {
  const ch = (k) => { const n = nodes[k]; return n && n.t === "x" && !isCs(n.v) && catOf(n.v) !== CAT.SPACE ? String.fromCodePoint(codeOf(n.v)) : ""; };
  const sp = (k) => { while (k < nodes.length && this.isSp(nodes[k])) k++; return k; };
  const reg = (k) => { const n = nodes[k]; return n && n.t === "x" && isCs(n.v) && LENGTHS.has(this.I.name(n.v)) ? this.I.name(n.v) : null; };
  const kw = (k, w) => { k = sp(k); for (const c of w) { if (ch(k).toLowerCase() !== c) return -1; k++; } return k; };
  const UNITS = ["pt", "pc", "in", "bp", "cm", "mm", "dd", "cc", "sp", "em", "ex", "mu", "px"], FIL = ["filll", "fill", "fil"];
  // (one amount from k: {end: the index after it, css, reg}, or null)
  const one = (k, fil) => {
    k = sp(k); let neg = false;
    while (ch(k) === "-" || ch(k) === "+") { if (ch(k) === "-") neg = !neg; k = sp(k + 1); }
    let num = ""; while (/[0-9.,]/.test(ch(k)) && num.length < 40) { num += ch(k) === "," ? "." : ch(k); k++; }
    if (/\d/.test(num) && this.csName(nodes[k]) === "sb@zpt") return { end: k + 1, css: (neg ? "-" : "") + num + "pt", reg: null };
    const r = reg(sp(k));
    if (r) return { end: sp(k) + 1, css: "", reg: r, num };
    if (!/\d/.test(num)) return null;
    const t = kw(k, "true"); if (t >= 0) k = t;
    for (const u of fil ? FIL.concat(UNITS) : UNITS) { const e = kw(k, u); if (e >= 0) return { end: e, css: (neg ? "-" : "") + num + u, reg: null }; }
    return null;
  };
  const d = one(i + 1, false); if (!d) return ["", i];
  if (d.reg) this.problem("command", d.reg);
  let last = d.end - 1;
  // (a glue register is the whole of the glue, as TeX reads it: "\hskip\parskip plus 1 inch" prints "plus 1 inch"; a
  //  dimension's, or a multiple of either, goes on)
  if (glue && !(d.reg && !d.num && SKIPS.has(d.reg))) {
    for (const part of ["plus", "minus"]) { const k = kw(last + 1, part); const s = k >= 0 ? one(k, true) : null; if (s) last = s.end - 1; }
  }
  return [/fil/.test(d.css) ? "" : d.css, last];
};
Renderer.prototype.charCode = function (s) {
  s = s.trim(); let m;
  if ((m = /^"([0-9A-Fa-f]+)$/.exec(s))) return parseInt(m[1], 16) <= 0x10ffff ? parseInt(m[1], 16) : null;
  if ((m = /^'([0-7]+)$/.exec(s))) return parseInt(m[1], 8);
  if ((m = /^`\\?(.)$/u.exec(s))) return m[1].codePointAt(0);
  if ((m = /^([0-9]+)$/.exec(s))) return parseInt(m[1], 10) <= 0x10ffff ? parseInt(m[1], 10) : null;
  return null;
};
Renderer.prototype.colorOf = function (name, model) {
  if (model) return this.parseColor(model.trim(), name);
  if (Object.hasOwn(this.colors, name)) return this.colors[name];
  if (Object.hasOwn(COLORS, name)) return COLORS[name];
  // (xcolor's mixes, by its manual: c!p is p% of c and the rest white; c1!p!c2 is p% of c1 and the rest c2; each further
  //  !q!c3 mixes the result so far with c3 the same way; a trailing !q mixes it with white)
  const parts = name.split("!");
  if (parts.length > 1) {
    let cur = rgbOf(this.colorOf(parts[0].trim(), null));
    for (let k = 1; cur && k < parts.length; k += 2) {
      const p = parseFloat(parts[k]), next = k + 1 < parts.length ? rgbOf(this.colorOf(parts[k + 1].trim(), null)) : [255, 255, 255];
      if (!(p >= 0 && p <= 100) || !next) return null;
      cur = cur.map((x, q) => (x * p + next[q] * (100 - p)) / 100);
    }
    return cur ? "rgb(" + cur.map((x) => Math.round(x)).join(",") + ")" : null;
  }
  return null;
};
// (a CSS colour of the forms colorOf gives, #rgb, #rrggbb or rgb(r,g,b), as [r, g, b]; else null)
function rgbOf(c) {
  let m;
  if (!c) return null;
  if ((m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(c))) return m.slice(1).map((h) => parseInt(h + h, 16));
  if ((m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c))) return m.slice(1).map((h) => parseInt(h, 16));
  if ((m = /^rgb\((\d+),(\d+),(\d+)\)$/.exec(c))) return m.slice(1).map(Number);
  return null;
}
Renderer.prototype.parseColor = function (model, spec) {
  const nums = String(spec).split(",").map((x) => parseFloat(x));
  const ok = (a, n, max) => a.length === n && a.every((x) => Number.isFinite(x) && x >= 0 && x <= max);
  if (model === "rgb" && ok(nums, 3, 1)) return "rgb(" + nums.map((x) => Math.round(x * 255)).join(",") + ")";
  if (model === "RGB" && ok(nums, 3, 255)) return "rgb(" + nums.map((x) => Math.round(x)).join(",") + ")";
  if (model === "gray" && ok(nums, 1, 1)) { const g = Math.round(nums[0] * 255); return "rgb(" + g + "," + g + "," + g + ")"; }
  if (model === "HTML" && /^[0-9A-Fa-f]{6}$/.test(String(spec).trim())) return "#" + String(spec).trim();
  if (model === "cmyk" && ok(nums, 4, 1)) { const [c, m, y, k] = nums; return "rgb(" + [c, m, y].map((x) => Math.round(255 * (1 - x) * (1 - k))).join(",") + ")"; }
  return null;
};

// ------------------------------------------------------------------ picture -> SVG
class PicParser {
  constructor(R, kids, ctx) { this.R = R; this.k = kids; this.p = 0; this.ctx = ctx; this.lw = 0.4; this.items = []; this.u = R.unitlength; }
  sp() { while (this.p < this.k.length && (this.R.isSp(this.k[this.p]) || this.R.csName(this.k[this.p]) === "par")) this.p++; }
  ch(code) { this.sp(); if (this.R.isChar(this.k[this.p], code)) { this.p++; return true; } return false; }
  coord() {   // (x,y) -> [x, y] or null
    const save = this.p;
    if (!this.ch(40)) return null;
    let s = "";
    while (this.p < this.k.length && !this.R.isChar(this.k[this.p], 41)) { const n = this.k[this.p++]; s += n.t === "x" && !isCs(n.v) ? String.fromCodePoint(codeOf(n.v)) : ""; }
    this.p++;
    const parts = s.split(",").map((x) => parseFloat(x));
    if (parts.length !== 2 || !parts.every(Number.isFinite)) { this.p = save; return null; }
    return parts;
  }
  group() { this.sp(); const n = this.k[this.p]; if (n && n.t === "g") { this.p++; return n.kids; } if (n) { this.p++; return [n]; } return []; }
  optStr() { this.sp(); if (!this.R.isChar(this.k[this.p], 91)) return null; let s = ""; this.p++; while (this.p < this.k.length && !this.R.isChar(this.k[this.p], 93)) { const n = this.k[this.p++]; if (n.t === "x" && !isCs(n.v)) s += String.fromCodePoint(codeOf(n.v)); } this.p++; return s; }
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
      if (nm === "linethickness") { this.p++; const v = dimPt(this.R.str(this.group())); if (v !== null) this.lw = Math.max(0.05, Math.min(10, v)); continue; }
      if (nm === "setlength") { this.p++; const a = this.group(); const b = this.group(); if (this.R.str(a).trim() === "\\unitlength") { const v = dimPt(this.R.str(b)); if (v) this.u = v; } continue; }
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

// ------------------------------------------------------------------ entry
export function render(events, intern, opts) {
  let R = new Renderer(opts);
  let chunks = R.run(events, intern);
  // (a \cite or \ref in math ahead of its entry or label: a second run, as LaTeX's, with the first's labels and
  //  bibliography for those (mathRef): only when one of their keys is known by the end; once, so a document costs at most two
  //  runs)
  if (R.mathAhead?.some((n) => R.refKeys(n).some(Boolean))) { const R2 = new Renderer(opts); R2.prior = { labels: R.labels, bib: R.bib }; chunks = R2.run(events, intern); R = R2; }
  // (hyperref's targets: the first of each name in the page kept, later ones dropped, as a link goes to one place)
  const seen = new Set();
  for (let k = 0; k < chunks.length; k++) if (chunks[k].includes('<span id="h')) chunks[k] = chunks[k].replace(HT_SPAN, (m) => (seen.has(m) ? "" : (seen.add(m), m)));
  const cites = R.cites ? { all: R.cites.all, keys: [...R.cites.keys.values()], over: R.cites.over, ...(R.cites.allAt !== undefined ? { allAt: R.cites.allAt } : {}) } : { all: false, keys: [], over: false };
  const unknown = [...R.unknown].sort((a, b) => b[1] - a[1]).slice(0, 40);
  return { chunks, chunkPos: R.chunkPos, sageItems: R.sageItems, sageStates: R.sageStates, imageRefs: [...R.imageRefs], inputMisses: R.inputMisses, frames: R.frameList, problems: R.pre.concat(R.problems), cites, beamer: R.cls === "beamer",
    needBeamer: !beamer && (R.cls === "beamer" || !!R.needBeamer),
    needFigures: !figures && !!R.needFigures,
    needFrontmatter: !frontmatter && !!R.needFrontmatter,
    needAlgorithms: !!R.needAlgorithms,
    page: R.cls === "beamer" ? null : pageOf(R.cls, R.clsOpt, R.geom ?? null, geometry),
    needGeometry: !geometry && !!R.geom && R.cls !== "beamer",
    needJournals: !journals && !!R.needJournals,
    needNatbib: !!R.needNatbib,
    stats: Object.assign({}, R.stats, { unknown, labels: R.labels.size, refs: R.refs.length, toc: R.toc.length, sageItems: R.sageItems.length }) };
}
