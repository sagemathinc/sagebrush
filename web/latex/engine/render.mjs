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
import { Machine, SPACE_TOK, CAT, isCs, catOf, codeOf, mkChar, meaning, depthOf, tocDepthOf, hasChapters, ARABIC_PART, KOMA, setExtKnown, setDocNames, addClassNames, impliedBy, revMode } from "./demo-machine.mjs";
// (a command KaTeX draws, for \let to it (core/machine.mjs extMean): asked of KaTeX once per name)
const KATEX_KNOWN = new Map();
setExtKnown((name) => {
  if (!renderToString || !/^[A-Za-z]+$/.test(name)) return false;
  let k = KATEX_KNOWN.get(name);
  // (alone, or with arguments: \mathbb and \frac need them, \big a delimiter; \left and the like stand only in a pair)
  if (k === undefined) { k = /^(?:left|right|middle)$/.test(name) || ["", "{a}", "{a}{b}", "("].some((args) => { try { renderToString("\\" + name + args, { throwOnError: true, strict: "ignore" }); return true; } catch { return false; } }); KATEX_KNOWN.set(name, k); }
  return k;
});
import { boxPackage, mayLoadAms, needsSaying, ENV_PACKAGE, HARMLESS, STANDARD_CLASSES } from "./packages.mjs";
import { pageOf } from "./page.mjs";
import { TEXT_SYMBOLS, ACCENTS, SIZES, COLORS, JOURNAL_NAMES } from "./symbols.mjs";
import { symbolCommands } from "./mathsymbols.mjs";
import { isTikzError, TIKZ_LIMITS, utf8Len } from "./tikz-shared.mjs";
import { itemOf, isCodeEnv, UNSUPPORTED_ENVS, STALE_TITLE, isPy, isMagma, isNonSage } from "./sagetex.mjs";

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
const roman = (n) => { if (n <= 0) return ""; if (n > 100000) return String(n); const v = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]]; let s = ""; for (const [k, r] of v) while (n >= k) { s += r; n -= k; } return s; };
const alph = (n) => (n >= 1 && n <= 26 ? String.fromCharCode(96 + n) : n ? String(n) : "");
const Alph = (n) => alph(n).toUpperCase();
// (a label or reference template with the item's number in place of \arabic*, \alph*, \Alph*, \roman*, \Roman*)
const SEC_NAMES = ["chapter", "section", "subsection", "subsubsection", "paragraph", "subparagraph"];
const labelFill = (t, n) => t.replace(/\\(arabic|alph|Alph|roman|Roman|fnsymbol) *\*/g, (_, f) => f === "arabic" ? String(n) : f === "fnsymbol" ? fnsym(n) : f === "alph" ? alph(n) : f === "Alph" ? Alph(n) : f === "roman" ? roman(n) : roman(n).toUpperCase());
// a TeX dimension -> CSS (fixed units only), or null; rel = the length of 1\textwidth in CSS (a percentage)
const OV_STEPS_MAX = 100;   // (a frame's steps, at most)
// beamer's frames, blocks and overlay commands are engine/beamer.mjs, installed by the host (installBeamer): the worker
// when a render says it needs them (needBeamer: the class beamer, or an overlay command met), and then renders again;
// the CLI and the tests at once. Until then they render as an unknown environment or command would
const BEAMER_CMDS = new Set(["only", "uncover", "visible", "invisible", "pause", "onslide", "alt"]);
let beamer = false;
export function installBeamer(m) { m.install(Renderer.prototype, CMDS, { esc, OV_STEPS_MAX, colWidth, SIZE_EM, labelFill, charNode: (c) => ({ t: "x", v: mkChar(CAT.OTHER, c.codePointAt(0)) }) }); beamer = true; }
// Package-specific rendering stays in the worker's optional algorithms chunk.
export let algorithms;
export function installAlgorithms(m) { algorithms = m; }
// TikZ's drawing is engine/figures.mjs (tikz.mjs), installed by the host (installFigures) as beamer's is: until then a
// tikzpicture is a placeholder and the render says it needs the figures (needFigures), and the host renders it again
let figures = false;
export function installFigures(m) { m.install(Renderer.prototype, { texMath, KATEX_ERROR, tree: () => renderToHTMLTree, dimPt, isCs, codeOf, mathSrc, mathMacros }); figures = true; }
let exam;
export function installExam(m) { exam = m.install({ alph, roman, cssDim, fitsBoxes }); }
const boxCmds = {};
export function installBoxes(m) {
  Machine.prototype.boxPackage = m.definitions({ CAT, mkChar, catOf, SPACE_TOK });
  m.install(Renderer.prototype, boxCmds, cssDim, CMDS);
}
// the math fix-ups (engine/mathfix.mjs: macros and column specifications for what KaTeX lacks) are installed by the
// host as beamer's code is: until then a formula KaTeX failed on, or with a command it doesn't know, says the render
// needs them (needMath), and the host renders it again
let mathfix = null;
export function installMathfix(m) { mathfix = m; }
// journal classes' front matter (revtex, aastex, elsarticle, IEEEtran's authors) is engine/frontmatter.mjs, installed as beamer's is: until
// then such a document's title block is the article's, and the render says it needs it (needFrontmatter)
const FM_CLASS = /^(revtex4-[12]|aastex\d*|elsarticle|IEEEtran)$/;
export let frontmatter = false;
export function installFrontmatter(m) { if (!frontmatter) addClassNames(m.CLASS_COMMANDS); m.install(Renderer.prototype, CMDS, { esc, Flow, FNSYM, roman, cssDim }); frontmatter = true; }
// geometry's options (engine/geometry.mjs) are a chunk too, installed by the host (installGeometry): until then a
// document that loads geometry has its class's page and the render says it needs it (needGeometry)
let geometry = null;
export function installGeometry(m) { geometry = m.install(); }
// enumitem's and the enumerate package's lists and calc's expressions (engine/lists.mjs) are a chunk too (installLists):
// until then a list has LaTeX's own labels and the render says it needs them (needLists)
let lists = false;
export function installLists(m) { m.install(Renderer.prototype, Machine.prototype, CMDS, { mayLoadAms, labelFill, CAT, mkChar, isCs, meaning, TAG_MARK, SEC_LEVEL, CAPS, ARABIC_PART }); lists = true; }
// (LaTeX's own programming commands, engine/internals.mjs: the machine's, asked for by one that is run)
export { installInternals } from "./demo-machine.mjs";
// the journal abbreviations' text (\apj: "ApJ") is engine/journals.mjs, installed by the host (installJournals) as the
// figures are: until then a journal's name shows as written and the render says it needs them (needJournals)
let journals = null;
// (AASTeX 6 and later: aastex6, aastex62, aastex63, aastex631, aastex701 print the same forms. The unversioned aastex
//  class is AASTeX 5.x, whose forms differ (\apjl is "ApJ" there): no table, so its names are said as unknown, as before)
const journalFamily = (cls) => (cls === "mnras" ? "mnras" : /^aastex[67]\d*$/.test(cls ?? "") ? "aastex" : null);
export function installJournals(m) { journals = m.install(); }
// (the names a document prints, redefined or in babel's languages, engine/docnames.mjs, the same way: until then English)
export let docNames = null;
export function installDocNames(m) { const x = m.install({ meaning, mkChar, CAT, catOf, depthOf }); docNames = x.renderer; setDocNames(x.machine); }
// (hyperref's names for \autoref, by counter; a theorem's only where its counter is named "theorem" (#18813))
const AUTO = { part: "Part", chapter: "chapter", section: "section", subsection: "subsection", subsubsection: "subsubsection", paragraph: "paragraph", subparagraph: "subparagraph", equation: "Equation", figure: "Figure", table: "Table", item: "item", footnote: "footnote", appendix: "Appendix", theorem: "Theorem" };
// natbib's citations (engine/natbib.mjs) are a chunk too, installed by the host (installNatbib): until then a document
// that loads natbib is cited as LaTeX's own \cite would and the render says it needs it (needNatbib)
let natbib = false;
export function installNatbib(m) { m.install(Renderer.prototype, { esc, htmlPlain, TAG_MARK, revMode }); natbib = true; }
// the tables' code (engine/tables.mjs) is a chunk too, installed by the host (installTables) as the figures are: until
// then a table is a placeholder and the render says it needs it (needTables)
let tables = false;
export function installTables(m) { m.install(Renderer.prototype, { esc, Flow, CAT, isCs, catOf }); tables = true; }
// cleveref's and \nameref's texts and footnotes' own formats (engine/refnames.mjs) are a chunk too: until then such a
// reference is empty, a note numbered, and the render
// says it needs them (needRefNames)
let refNames = false;
export function installRefNames(m) { m.install(Renderer.prototype, { esc, unesc }); refNames = true; }
// how a code item (\sage, \py, \magma and their environments) is shown (engine/sageshow.mjs) is a chunk too, for a document
// that has one: until then an item is nothing and the render says it needs it (needSageShow)
const none = () => "";
let show = { stateOf: () => ({}), savedStates: () => [], mathPart: none, inlineHtml: none, blockHtml: none, mathFailHtml: none, whyRejected: none, staleTitle: none }, sageShow = false;
export function installSageShow(m) { show = m; sageShow = true; }
const PT = { pt: 1, bp: 1.00375, pc: 12, mm: 7227 / 2540, cm: 7227 / 254, in: 72.27, px: 0.75, sp: 1 / 65536, em: 10, ex: 4.3, dd: 1238 / 1157, cc: 14856 / 1157 };
function cssDim(s, whole = false) {
  const m = /^\s*(-?(?:\d+\.?\d*|\.\d+))\s*(pt|mm|cm|in|em|ex|bp|pc|px|sp|\\textwidth|\\linewidth|\\columnwidth|\\hsize|\\textheight)?/.exec(String(s));
  if (!m || (whole && m[0] !== s)) return null;
  let v = parseFloat(m[1]); const u = m[2] || "pt";
  if (!Number.isFinite(v)) return null;
  if (u.startsWith("\\")) { if (u === "\\textheight") return Math.max(-100, Math.min(100, v * 60)).toFixed(2) + "vh"; return Math.max(-100, Math.min(100, v * 100)).toFixed(2) + "%"; }
  const pt = PT[u];
  v = Math.max(-2000, Math.min(2000, v * pt));
  return (u === "em" || u === "ex") ? (parseFloat(m[1]).toFixed(3) + u) : v.toFixed(2) + "pt";
}
// (a beamer column's width: a length, or a bare number, what is left of 0.5\textwidth once \textwidth has expanded to
//  nothing in the preview: a share of the frame's width)
// (a column's width as TeX reads it: a sign, a decimal comma, a bare \textwidth (1 of it), a bare number (that share of the
//  line, the short form's own))
const colWidth = (t, dim = cssDim) => {
  const m = /^\s*([-+\s]*)/.exec(String(t)), neg = (m[1].match(/-/g) ?? []).length % 2 === 1;
  const s = String(t).slice(m[0].length).trim().replace(/^(\d*),(\d)/, "$1.$2"), u = /^\\(?:textwidth|linewidth|columnwidth|hsize)\b/.test(s) ? "1" + s : s;
  if (neg) return "0%";
  return /^(?:\d+\.?\d*|\.\d+)$/.test(u) ? Math.max(0, Math.min(100, parseFloat(u) * 100)).toFixed(2) + "%" : dim(u) || "100%";
};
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
  // (the names a node prints, said just before it: docnames.mjs)
  const named = (at, k) => { at.kids[k].nms = at.hold; at.hold = undefined; };
  for (const e of events) {
    if (typeof e !== "object") continue;
    if (e.k === "be") open.push(e);
    else if (e.k === "ee") { let i = open.length - 1; while (i >= 0 && open[i].env !== e.env) i--; if (i >= 0) open.length = i; }
  }
  for (const e of open) unended.add(e);
  for (const e of events) {
    const before = top().kids.length, at = top();
    if (typeof e === "number") { top().kids.push({ t: "x", v: e }); if (at.hold) named(at, before); if (pos >= 0) { at.kids[before].p = pos; pos = -1; } if (fp !== undefined) { at.kids[before].fp = fp; fp = undefined; } continue; }
    if (e.k === "pos") { pos = last = e.at; continue; }
    if (e.k === "fpos") { fp = e.file ? { file: e.file, line: e.line } : null; continue; }
    switch (e.k) {
      case "o": { const g = { t: "g", kids: [] }; top().kids.push(g); st.push(g); break; }
      // (a group's end closes it, and the environments begun in it that no \end ever closes: \author{A\begin{x} B}, as
      //  IEEEtran's \linebreakand writes it, else such an environment took the rest of the document into the group. One
      //  that an \end closes later stays open, as LaTeX keeps it: beamer's \only<1>{\begin{description}} ... \end)
      case "c": { let i = st.length - 1; while (i > 0 && st[i].t === "e" && st[i].unended) i--; if (i > 0 && st[i].t === "g") st.length = i; break; }
      case "be": { const n = { t: "e", env: e.env, user: !!e.user, ...(e.ns ? { ns: e.ns } : {}), kids: [] }; if (unended.has(e)) n.unended = true; top().kids.push(n); st.push(n); break; }
      case "ee": { let i = st.length - 1; while (i > 0 && !(st[i].t === "e" && st[i].env === e.env)) i--; if (i > 0) st.length = i; break; }
      case "sec": { const n = { t: "s", cmd: e.cmd, star: !!e.star, short: e.short, runin: e.runin, gap: e.gap, num: e.num, lvl: e.lvl, nonum: !!e.nonum, kids: [] }; top().kids.push(n); st.push(n); break; }
      case "eot": { let i = st.length - 1; while (i > 0 && st[i].t !== "s" && st[i].t !== "nm") i--; if (i > 0) st.length = i; break; }
      case "verb": top().kids.push({ t: "v", text: e.text, ...(e.star ? { star: true } : {}) }); break;
      case "colcounter": top().counter = true; break;
      case "ctr": top().kids.push({ t: "C", name: e.name, v: e.v, add: e.add, from: e.from }); break;
      case "rsc": top().kids.push({ t: "K", name: e.name, num: e.num, step: e.step }); break;
      case "snap": top().kids.push({ t: "SN", id: e.id, text: e.text }); break;
      case "nc": top().kids.push({ t: "NC", name: e.name, within: e.within, off: e.off, v: e.v }); break;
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
        top().kids.push({ t: "R", cmd: e.cmd, key: e.key, opt: e.opt, ...(e.pre ? { pre: e.pre } : {}), ...(e.ns ? { ns: e.ns } : {}), star: !!e.star, ...(e.all ? { all: true } : {}), ...(e.cap ? { cap: true } : {}), ...(e.as !== undefined ? { as: e.as, al: e.al } : {}), ...(e.end !== undefined ? { end: e.end } : {}) }); break;
      case "doc": st.length = 1; root.kids.push({ t: "doc" }); break;
      case "cls": top().kids.push({ t: "cls", cls: e.cls, opt: e.opt, left: e.left }); break;
      case "algEnv": if (at.env === e.env && !before) { at.user = false; at.algorithm = true; } break;
      case "algCmd": top().kids.push({ t: "x", v: e.v, algCmd: e.cmd, own: e.own }); break;
      case "natbib": top().kids.push({ t: "natbib", opt: e.opt, more: e.more }); break;
      case "box":
        if (e.cmd) top().kids.push({ ...e, t: "box" });
        else if (top().env === e.env) top().box = true;
        break;
      case "fmt": top().kids.push({ t: "fmt", name: e.name, tpl: e.tpl }); break;
      case "amsthm": case "glob": top().kids.push({ t: e.k }); break;
      case "nm": { const n = { t: "nm", name: e.name, lang: e.lang, kids: [] }; if (e.cap) at.hold = { ...at.hold, [e.name]: n.kids }; else at.kids.push(n); if (e.lang === undefined) st.push(n); continue; }
      case "geom": top().kids.push({ t: "geom", opt: e.opt }); break;
      case "pkg": top().kids.push({ t: "pkg", names: e.names, where: e.where || {}, opt: e.opt, left: e.left }); break;
      case "lists": top().kids.push({ t: "lists" }); break;
      // (a Magma name the document defines itself: ours is off for it, said once by check and the editor)
      case "own": top().kids.push({ t: "own", name: e.name, kind: e.kind }); break;
      case "err": top().kids.push({ t: "err", code: e.code, name: e.name, text: e.text, bm: e.bm, pkg: e.pkg }); break;
      default: break;
    }
    if (at.hold && at.kids.length > before) named(at, before);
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
    // (a hanging paragraph's shape, engine/lengths.mjs)
    const hang = this.hang?.(this) ?? ""; this.hang = null;
    this.cur().items.push('<div class="p' + (cls ? " " + cls : "") + '"' + hang + ">" + h + "</div>");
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

// ------------------------------------------------------------------ KaTeX
// (formulas drawn: the KGEN last ones or more; past that the older half goes, a formula still used moved to the newer. KGEN
//  grows with the document, so a book's own formulas all stay)
let KCACHE = new Map(), KOLD = new Map(), KGEN = 20000;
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
// (a formula's source and macros as KaTeX gets them, the one way for drawing (texMath) and for a TikZ node's layout
//  (tikzLabel): accents' fonts braced, and the math fix-ups when installed (installMathfix): the source made one KaTeX
//  reads, their macros under the document's own)
const mathSrc = (src, macros) => (mathfix ? mathfix.fix(braceAccentFonts(src), macros) : braceAccentFonts(src));
const mathMacros = (macros) => Object.assign({}, mathfix?.MACROS, macros);
const kput = (key, hit) => { if (KCACHE.size >= KGEN) { KOLD = KCACHE; KCACHE = new Map(); } KCACHE.set(key, hit); };
function texMath(src, display, macros, macroSig, stats) {
  src = mathSrc(src, macros);
  // (with the math fix-ups the key is marked, so a formula cached before they came is drawn again; the macros are
  //  merged where KaTeX's copy of them is made, on a miss only, so a definition made in the body after the signature
  //  is still seen)
  const key = (mathfix ? "M" : "") + (display ? "D" : "I") + macroSig + "\u0000" + src;
  stats.formulas++;
  let hit = KCACHE.get(key);
  if (hit === undefined && (hit = KOLD.get(key)) !== undefined) kput(key, hit);
  if (hit === undefined) {
    let warnings = 0, html, undef = [];
    const opts = (throwOnError) => ({ displayMode: display, throwOnError, trust: false, maxSize: 20, maxExpand: 1000,
      strict: () => { warnings++; return "ignore"; }, macros: mathMacros(macros), output: "htmlAndMathml" });
    try { html = renderToString(src, opts(true)); }
    catch (e0) {
      // (the others after the first: each named in turn, made known as KaTeX shows it, text, at most UNDEF_MAX)
      const found = [], more = mathMacros(macros), U = "Undefined control sequence: ";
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
    kput(key, hit);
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
// (after a heading that ends in punctuation, no period, as amsthm's space factor has it; one mark after a capital is no end,
//  and closing brackets and quotes don't count)
export const headStop = (h) => (/(?<!\p{Lu})[.?!:;,][)\]'"\u2019\u201d]*$/u.test(noHt(h).replace(/<[^>]*>/g, "").trim()) ? "" : ".");
const noHt = (h) => (h.includes('<span id="h') ? h.replace(HT_SPAN, "") : h);
// (the first line marker in a node list, depth first: where a group of nodes starts in its file)
const firstMark = (ns) => { for (const n of ns || []) { if (n.p !== undefined || n.fp !== undefined) return n; const k = firstMark(n.kids); if (k) return k; } return null; };
// (what a float's captions are, by its environment, and the names of those that aren't figures)
const FLOATS = /^(?:wrap|sideways|SC|long)?(figure|table|algorithm)\*?$/;
const CAPS = { table: "Table", algorithm: "Algorithm", lstlisting: "Listing", listing: "Listing" };
// (the names the classes print, as commands: \refname, \figurename)
const NAMES = { ref: "References", bib: "Bibliography", contents: "Contents", listfigure: "List of Figures", listtable: "List of Tables", figure: "Figure", table: "Table", abstract: "Abstract", index: "Index", chapter: "Chapter", appendix: "Appendix" };
const SEC_LEVEL = { part: -1, chapter: 0, section: 1, subsection: 2, subsubsection: 3, paragraph: 4, subparagraph: 5 };
const NOOP = new Set(["arraybackslash", "sb@zpt", "relax", "protect", "makeatletter", "makeatother", "sloppy", "fussy", "nobreak", "allowbreak", "frenchspacing", "nonfrenchspacing",
  "ignorespaces", "leavevmode", "null", "vfill", "vfil", "nopagebreak", "nolinebreak", "indent",
  "makeindex", "makeglossary", "maketitle@", "frontmatter", "mainmatter", "backmatter", "normalsize", "selectfont",
  "flushbottom", "raggedbottom", "strut", "unskip", "hss", "hfilneg", "break", "filbreak", "goodbreak", "noindent@", "centerline@", "displaystyle", "textstyle", "boldmath", "unboldmath",
  "thicklines@", "FloatBarrier", "vss", "smallskipamount", "ifhmode", "fi", "else",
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
// commands whose arguments are consumed silently: name -> [optional count, mandatory count]
// (saved boxes: their copies, all \usebox's together, at most BOX_MAX: each copy's HTML characters, and BOX_KEY for each
//  of its SageTeX items, which a box with no HTML still copies (the correctness review, BOX653-EXPAND-1's residual))
// (the citation commands: LaTeX's \cite, natbib's \citep and \citet, and natbib's others, which only natbib's marks)
const NAT_ALT = new Set(["citealt", "citealp", "citeauthor", "citeyear", "citeyearpar", "citenum", "citetext", "citetalias", "citepalias", "onlinecite", "textcite"]);
const CITE_CMDS = new Set(["cite", "citep", "citet", ...NAT_ALT]);
// (the distinct keys a document's citations name, kept for its .bib's .bbl: a bound on what is kept, not on the document)
export const CITE_KEYS = 4096;
export const BOX_MAX = 1 << 20, BOX_KEY = 16;
export const boxCost = (b) => b.h.length + BOX_KEY * b.keys.length;
export const fitsBoxes = (used, add) => used + add <= BOX_MAX;
// (cleveref's names, singular and plural, and \Cref's for its abbreviated ones)
const GOBBLE = { index: [0, 1], glossary: [0, 1], markboth: [0, 2], markright: [0, 1], pagestyle: [0, 1], thispagestyle: [0, 1],
  hypersetup: [0, 1], lstset: [0, 1],
  hyphenation: [0, 1], graphicspath: [0, 1], DeclareGraphicsExtensions: [0, 1],
  DeclareGraphicsRule: [0, 4], lstdefinelanguage: [1, 1], lstdefinestyle: [0, 2], geometry: [0, 1], pgfplotsset: [0, 1],
  sisetup: [0, 1], captionsetup: [1, 1], setlist: [1, 1], newgeometry: [0, 1], titleformat: [1, 5], titlespacing: [0, 4], fancyhead: [1, 1], fancyfoot: [1, 1],
  fancyhf: [0, 1], linespread: [0, 1], setstretch: [0, 1], enlargethispage: [0, 1], includeonly: [0, 1], newsavebox: [0, 1], allowdisplaybreaks: [1, 0], restylefloat: [0, 1],
  floatstyle: [0, 1], newfloat: [1, 3], floatname: [0, 2], DeclareUnicodeCharacter: [0, 2], colorlet: [0, 2], pdfbookmark: [1, 2],
  bookmark: [1, 1], bookmarksetup: [0, 1], phantomsection: [0, 0], urlstyle: [0, 1], newtheoremstyle: [0, 9], crefname: [0, 3], Crefname: [0, 3], includepdf: [1, 1], printbibliography: [1, 0], addbibresource: [1, 1],
  usetheme: [1, 1], usecolortheme: [1, 1], usefonttheme: [1, 1], useinnertheme: [1, 1], useoutertheme: [1, 1], setbeamertemplate: [0, 2],
  setbeamercolor: [0, 2], setbeamerfont: [0, 2], setbeamersize: [0, 1], setbeamercovered: [0, 1], titlegraphic: [0, 1], logo: [0, 1],
  AtBeginSection: [1, 1], AtBeginSubsection: [1, 1], beamertemplatenavigationsymbolsempty: [0, 0] };

// (LaTeX's footnote symbols, \fnsymbol's order: \thanks marks)
const FNSYM = ["\u2217", "\u2020", "\u2021", "\u00a7", "\u00b6", "\u2016", "\u2217\u2217", "\u2020\u2020", "\u2021\u2021"];
const fnsym = (k) => (k ? FNSYM[k - 1] ?? String(k) : "");

// (the classes whose \maketitle leaves \thanks as it is)
const LATE_THANKS = /^(memoir|scr|llncs|acmart|paper|beamer|revtex|aastex|elsarticle)/;
// (a title's fields, in the order their notes are listed; other: one not read here (authblk's \affil, KOMA's \subject))
const FIELDS = ["title", "subtitle", "author", "institute", "info", "dedicatory", "translator", "date", "other"];
// (the classes whose title notes are numbered with the footnotes)
const NUM_NOTES = /^(beamer$|tufte-)/;
class Renderer {
  constructor(opts) {
    this.opts = opts || {};
    this.lenNames = new Map();   // (the lengths the document makes, \newlength: named everywhere, wherever made)
    this.images = this.opts.images || {}; this.imageRefs = new Set(); this.inputMisses = [];
    this.cls = "article"; this.book = false; this.clsOpt = ""; this.twocol = undefined; this.col = 1; this.nat = this.natBase = null; this.natAll = false;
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
    this.ctr = { part: 0, chapter: 0, section: 0, subsection: 0, subsubsection: 0, paragraph: 0, subparagraph: 0, equation: 0, parentequation: 0, figure: 0, table: 0, footnote: 0, mpfootnote: 0 };
    this.appendix = false; this.nm = {}; this.matter = 0; this.kpre = this.kap = null;
    // (subs: the counters each one resets; a theorem's counter is one of ctr too)
    this.subs = Object.create(null); this.thms = {}; this.thmStyle = "plain";
    // (engine/lists.mjs: what \setlist gave and the last list of each kind ended, in this group; each series, by name,
    //  global; the lists \newlist made)
    this.listSt = {}; this.series = new Map(); this.newLists = null;
    this.labels = new Map(); this.labelKeys = []; this.target = { text: "", id: "", kind: "" };
    this.refs = []; this.toc = []; this.fnotes = []; this.bib = new Map(); this.bibN = 0;
    this.meta = { title: null, author: null, date: null, thanks: [], tf: {} }; this.loose = []; this.titles = [];
    // (the SageTeX items in each title field, shown where \\maketitle or \\titlepage prints it: run, sageField)
    this.metaSage = { title: [], subtitle: [], author: [], date: [], institute: [], thanks: [] }; this.sageField = null;
    this.macros = { "\\varheartsuit": "\\heartsuit", "\\vardiamondsuit": "\\diamondsuit" }; this.macroSig = ""; this.colors = {}; this.colorSpecs = {};
    this.boxes = new Map(); this.boxUsed = 0;   // (saved boxes: \sbox, \savebox, lrbox; shown by \usebox, BOX_MAX for the copies)
    this.pkgSaid = new Set(); this.pre = [];
    this.unknown = new Map(); this.stats = { katexErrors: 0, katexErrorSamples: [], katexWarnings: 0, unknownCommands: 0, formulas: 0 };
    this.idn = 0; this.lists = []; this.unitlength = 1; // pt
    this.secnumdepth = 3;
    this.cites = { seq: new Map(), seen: new Map(), over: false, toc: [], figure: [], table: [], tf: {}, last: new Map() };
  }
  nid(p) { return p + "-" + (++this.idn); }
  // (a target: every one written, the page keeping the first of each name that is shown (render, below), so one in a
  //  saved box never used takes no name)
  htTarget(name) { return '<span id="' + htId(name) + '"></span>'; }
  // (tex: a number with TeX in it, \textbf{1} or 1$'$, is typeset where it is referred to, as a \tag is)
  setTarget(text, id, kind, tex = kind === "equation") { this.target = { text: String(text), id, kind }; if (tex && /[\\$]/.test(text)) this.target.tex = text; }
  // (\refstepcounter of a counter of the document's own: a \label after it is that counter's, its \the as LaTeX prints it;
  //  local, as LaTeX's \@currentlabel is, so a group or an environment ending gives the label before it back)
  counterTarget(n) { if (n.step) this.stepCtr(n.name); this.setTarget(n.num === undefined ? this.numText(n.name) : this.counterText(n.num), "", n.name, true); this.target.local = true; }
  // (a counter stepped, and every one reset within it, and within those, back to 0)
  stepCtr(c) {
    const L = this.enumOf(c), S = (this.savedCtr ??= Object.create(null));
    if (L) L.n = step(L.n); else if (/^enum/.test(c) || c in S) S[c] = step(S[c] ?? 0); else { c = this.thmKey(c); this.ctr[c] = step(this.ctr[c] || 0); }
    this.resets(c);
  }
  resets(c, seen = new Set([c])) {
    const lv = SEC_NAMES.indexOf(c);
    // (each heading's counter the next level's, unless \counterwithout took it out)
    for (const x of [...(lv < 0 ? [] : SEC_NAMES.slice(lv + 1, lv + 2)), ...(this.subs[c] ?? [])]) if (!seen.has(x) && !this.cut?.[c + ">" + x]) { seen.add(x); const L = this.enumOf(x); if (L) L.n = 0; if (Object.hasOwn(this.ctr, x)) this.ctr[x] = 0; else if (this.savedCtr?.[x]) this.savedCtr[x] = 0; this.resets(x, seen); }
  }
  // (the counter a theorem's environment counts by: its own, or the one it shares, a theorem's or \newtheorem{x}[equation]'s)
  thmKey(c) { return (Object.hasOwn(this.thms, c) && this.thms[c].shared) || c; }
  // (what LaTeX prints for a counter the renderer counts, as a \ref to it is)
  numText(c) {
    const L = this.enumOf(c);
    return L ? this.itemText(L) : c in SEC_LEVEL ? this.numOf(c) : Object.hasOwn(this.thms, c) ? this.thmNum(c) : Object.hasOwn(this.ctr, c) ? this.ctrText(c) : String(this.ctrVal(c) ?? "");
  }
  thmNum(c, depth = 0) {
    const key = this.thmKey(c), t = Object.hasOwn(this.thms, key) ? this.thms[key] : null, w = t?.within;
    // (the format of the counter it counts by: a \the<name> of one that shares another's is never read, as in LaTeX)
    if (Object.hasOwn(this.fmt, "the" + key)) { const f = this.evalFmt("the" + key, {}, true); if (f !== null) return f; }
    if (!t && key !== c) return this.numText(key);
    return (w ? (Object.hasOwn(this.thms, w) ? (depth < 9 ? this.thmNum(w, depth + 1) : "") : w in SEC_LEVEL || !Object.hasOwn(this.ctr, w) ? this.numOf(w) : this.ctrText(w)) + "." : "") + (this.ctr[key] ?? 0);
  }
  // (a counter the renderer numbers: its value now; undefined for any other)
  ctrVal(c) {
    const d = { enumi: 1, enumii: 2, enumiii: 3, enumiv: 4 }[c];
    return d ? this.enumOf(c)?.n ?? this.savedCtr?.[c] ?? 0 : Object.hasOwn(this.ctr, c) ? this.ctr[c] : Object.hasOwn(this.thms, c) ? this.ctr[this.thmKey(c)] ?? 0 : this.newOf?.(c)?.n ?? this.savedCtr?.[c];
  }
  // (a counter's \the from the machine: each format's mark filled, its value the machine's or, named with @, the
  //  renderer's own (an item's, a figure's, an equation's))
  counterText(t) {
    return t.replace(/\u0001(\w+):(-?\d+|@\w+)\u0002/g, (m, f, v) => {
      let k = v[0] === "@" ? this.ctrVal(v.slice(1)) : +v;
      // (\thepage: a page's number isn't known here, unless the document has just set it)
      if (k === undefined) { if (v === "@page") this.problem("command", "thepage"); k = 0; }
      return k < 0 && f !== "arabic" ? "" : labelFill("\\" + f + "*", k); });
  }
  // (a group's end: LaTeX's \@currentlabel, and cleveref's type with it, are local, so the text a \label takes is the one
  //  before the group (a \label after a display, a list, a figure or a closed group refers to the section around it);
  //  hyperref's \@currentHref is global, so the link and \autoref's type stay the last ones set (#18285))
  groupTarget(before) {
    const t = this.target;
    if (t === before) return;
    if (t.local) { this.target = before; return; }
    if (t.text !== before.text || (t.ckind ?? t.kind) !== (before.ckind ?? before.kind)) this.target = Object.assign({}, t, { text: before.text, tex: before.tex, ckind: before.ckind ?? before.kind });
  }
  // (a label: the current target, and the current label name, \nameref's: the last section's or caption's title)
  // (natbib's \citetalias{k}: each key's alias, a group after it, typeset; the last one's index)
  aliases(nodes, i, ctx) { const n = nodes[i]; n.html = []; while (n.html.length < n.as && nodes[i + 1]?.t === "g") { const k = ++i; n.html.push(n.al ? ["", []] : this.captured(() => this.inline(nodes[k].kids, ctx))); } return i; }
  label(key) { if (this.inShort || this.target.none) return; if (!this.labels.has(key)) { this.labels.set(key, Object.assign({ name: this.labelName ?? "" }, this.target)); this.labelKeys.push(key); } }
  refPh(n) { n.names = this.nm; this.refs.push(n); return "\u0001R" + (this.refs.length - 1) + "\u0002"; }
  journal(name, flow, st) {
    const f = JOURNAL_NAMES.has(name) && journalFamily(this.cls);
    if (f) { if (journals) flow.text(journals[f][name], st); else { this.needJournals = true; flow.text(name, st); } }
    return !!f;
  }
  unk(name, flow, st) {
    if (BEAMER_CMDS.has(name)) this.needBeamer = true;
    // (in the preamble, a command the preview doesn't know draws nothing and isn't said, unless check finds it misspelt:
    //  packages.ts classify, "Undefined control sequence")
    if (this.inPreamble) { this.prePush({ kind: "precommand", name, ...this.where() }); return; }
    if (name === "addvspace" || name === "hangindent") this.needLengths = true;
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
  // (a picture's source for tikz.mjs: as str, with its environments kept, so it can name what it doesn't draw: axis, ...
  //  A \cite, \ref, \nocite or \label in it: a mark, read as the node's line is typeset (picture.mjs tikzRefs), where a
  //  \foreach's variable in its key or note has its value)
  tikzStr(nodes) {
    let s = "";
    for (let i = 0; i < nodes.length; i++) {
      let n = nodes[i];
      if (this.csName(n) === "nocite") { const [a, j] = this.arg(nodes, i); n = { t: "L", cmd: "nocite", key: this.str(a) }; i = j; }
      if (n.t === "e") s += "\\begin{" + n.env + "}" + this.tikzStr(n.kids) + "\\end{" + n.env + "}";
      else if (n.t === "g") s += "{" + this.tikzStr(n.kids) + "}";
      else if (n.t === "R" || n.t === "L") {
        const f = [n.key, n.opt ?? "", n.pre ?? ""].map(String), cs = f.some((x) => x.includes("\\")), at = (this.tikzNodes ??= []).push(n);
        if (n.as) { n.kids = []; while (n.kids.length < n.as && nodes[i + 1]?.t === "g") n.kids.push(nodes[++i]); }
        // (a key or note with a command in it: its other characters out of tikz.mjs's sight, U+E100 on)
        s += "\\" + (n.cmd ?? "label") + "{\ue001" + at + ":" + (cs ? f.map((x) => x.replace(/(\\[A-Za-z@]+) ?|[\0-\x7f]/g, (c, w) => (w ? w + "\ue002" : String.fromCharCode(0xe100 + c.charCodeAt(0))))).join("\ue003") : "") + "}";
      } else s += this.str([n]);
    }
    return s;
  }
  tikzRef(n) { if (n.cmd === "nocite") this.cited(null, n.key); else if (n.t === "L") this.label(n.key); else this.cited(n); }
  // (the references of a picture that isn't drawn, in the order written, a node's text before its options: a style's where an
  //  option names it, its argument in its place; an unused style's not, nor a loop variable's. Its work is bounded for the
  //  whole document, styles naming styles many times over: past that, all those written in the picture)
  tikzCount(src) {
    const defs = new Map(); this.tikzFuel ??= 4e6;
    const mark = (i) => { const r = this.tikzNodes[i - 1]; if (!/[\\#]/.test(r.key)) this.tikzRef(r); };
    // (the end of an option, or of a group: a bracket inside braces is text, $[0,1)$)
    const end = (s, i, comma) => {
      for (let d = 0, b = 0; i < s.length && --this.tikzFuel > 0; i++) {
        const c = s[i];
        if (c === "\\") i++; else if (c === "{") d++; else if (c === "}") { if (--d < 0) return i; }
        else if (!d && c === "[") b++; else if (!d && c === "]") { if (--b < 0) return i; } else if (comma && c === "," && !d && !b) return i;
      }
      return i;
    };
    const opts = (s, n) => {
      if (n > 40) return;
      for (let i = 0, j; i < s.length && this.tikzFuel > 0; i = j + 1) {
        j = end(s, i, true);
        const [, k, v] = /^\s*([^={[]*)=?([^]*)$/.exec(s.slice(i, j)), name = k.trim().replace(/^\/tikz\//, ""), m = /^(.*?)\/\.([a-z]*) ?style/.exec(name), was = defs.get(m ? m[1] : name);
        if (m) defs.set(m[1], (m[2] ? (was ?? "") + "," : "") + v.trim().replace(/^\{([^]*)\}$/, "$1"));
        else if (was === undefined) text(v, n + 1);
        else { let q = 0; opts(was.replace(/#\d/g, () => (q++ ? "" : v)), n + 1); if (!q) text(v, n + 1); }
      }
    };
    const text = (s, n) => {
      let wait = [];
      const flush = () => { for (const o of wait) opts(o, n + 1); wait = []; };
      if (n <= 40) for (const re = /\ue001(\d+):|\\tikzset *\{|\\[^]|[[{;]/g; this.tikzFuel > 0;) {
        const m = re.exec(s), i = re.lastIndex; if (!m) break;
        if (m[1]) mark(m[1]);
        else if (m[0] === ";") flush();
        else if (m[0][0] !== "\\" || m[0].length > 2) {
          const t = s.slice(i, re.lastIndex = end(s, i));
          if (m[0] === "[") wait.push(t); else if (m[0] === "{") { text(t, n + 1); flush(); } else { flush(); opts(t, n + 1); }
        }
      }
      flush();
    };
    opts(this.tikzStyles || "", 0); text(src, 0);
    for (const [k, v] of defs) if (/^every /.test(k) && (/ (picture|path)$/.test(k) || k.split(" ").slice(1).every((w) => src.includes(w)))) opts(v, 0);
    if (this.tikzFuel <= 0) for (const m of src.matchAll(/\ue001(\d+):/g)) mark(m[1]);
  }
  inline(nodes, ctx) { const f = new Flow(true); this.group(nodes, Object.assign({}, ctx, { st: Object.assign({}, ctx.st) }), f); return f.inlineHtml(); }

  // ---- math source from nodes (expanded tokens back to TeX for KaTeX)
  // (a formula is a group: a \refstepcounter's target set in it ends with it)
  mathStr(nodes, row) {
    if (this.inMathStr) return this.mathStr1(nodes, row);
    const t0 = this.target; this.inMathStr = true;
    try { return this.mathStr1(nodes, row); } finally { this.inMathStr = false; this.groupTarget(t0); }
  }
  // (a \footnote in a formula: its mark there, its text at the foot, rendered as text, apart from the formula's own state)
  mathNote(n) {
    const own = { inMathStr: this.inMathStr, mCur: this.mCur, mCs: this.mCs, mathFails: this.mathFails, mathStale: this.mathStale };
    Object.assign(this, { inMathStr: false, mCur: null, mCs: null, mathFails: [], mathStale: "" });
    try { this.footnote(n, { st: {} }, new Flow(false)); } finally { Object.assign(this, own); }
    const f = this.fnotes[this.fnotes.length - 1];
    return this.fmt[this.inMini ? "thempfootnote" : "thefootnote"] == null ? f.k : this.mathMark(f.tex);
  }
  // (a mark in the document's format, noteMark's TeX for \text{}, as a formula's exponent)
  mathMark(t) { return /[\\$A-Za-z\s-]/.test(t) ? "\\text{" + t + "}" : t; }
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
            // (without amsmath \nonumber leaves equation its number; with it, equation's step is undone at once: row.own)
            const no = nm === "notag" || nm === "nonumber";
            if (row && (nm === "tag" || (no && !(row.own && nm === "nonumber" && !this.amsEq)))) { if (row.own && !row.nonum && !row.tag) this.ctr.equation--; row[no ? "nonum" : "tag"] = true; }
            // (a \tag{..}'s text is read once the row has been: rowStr)
            if (row && nm === "tag" && !row.text) { const [st, j0] = this.star(nodes, i), [a, j] = this.arg(nodes, j0); if (nodes[j]?.t === "g") { row.text = a; s += "\\tag " + (st ? "*" : "") + "{\ue020}"; i = j; break; } }
            if (no) break;
            if (/^(arabic|[aA]lph|[rR]oman)$/.test(nm)) { const [a, j] = this.arg(nodes, i), v = this.mathCtr(nm, this.str(a)); if (v !== null) { s += v; i = j; break; } }
            if (nm === "par") break;
            if (nm === "nocite") { const [a, j] = this.arg(nodes, i); this.cited(null, this.str(a)); i = j; break; }
            if (/^(?:advance|multiply|divide)$/.test(nm)) { while (this.isSp(nodes[i + 1])) i++; if (this.csName(nodes[i + 1])) i++; break; }   // (a length changed in a formula: no part of it)
            if (nm === "footnotemark") { const [o, j] = this.opt(nodes, i), n = o ? this.mathStr(o).trim() : String(this.ctr.footnote = step(this.ctr.footnote)), t = /^[+-]?\d+$/.test(n) && this.noteMark(+n, false)[2]; s += "\\text{$^{" + (t === false ? n : this.mathMark(t)) + "}$}"; i = j; break; }
            if (nm === "\r" || nm === "\t") { s += "\\ "; break; }   // (\<return>, \<tab>: control spaces, as in text)
            if (this.opCites && Object.hasOwn(this.opCites, nm)) for (const k of this.opCites[nm]) this.cited(null, k);
            s += "\\" + nm + (/^[A-Za-z@]+$/.test(nm) ? " " : "");
          } else {
            const c = catOf(n.v), k = codeOf(n.v);
            if (c === CAT.SPACE) s += " "; else if (c === CAT.PARAM) s += "\\#"; else s += String.fromCodePoint(k);
          }
          break;
        // (\tcbox in math, boxes.mjs: its options group dropped, its text boxed as \fbox; the box chunk's other markers say nothing in math)
        case "box": {
          if (n.cmd !== "tcbox") break;
          let j = i + 1; while (j < nodes.length && nodes[j].t !== "g") j++;
          let k = j + 1; while (k < nodes.length && nodes[k].t !== "g") k++;
          if (k < nodes.length) {
            // (a title, as the options group's {key}{value} pairs give it: drawn above the text, inside the box)
            const o = nodes[j].kids.filter((x) => x.t === "g"), body = this.mathStr(nodes[k].kids, row);
            let title = null;
            for (let q = 0; q + 1 < o.length; q += 2) if (this.str(o[q].kids).trim() === "title") title = this.mathStr(o[q + 1].kids, row);
            // (a title KaTeX can't hold inside the array (a bare & or #, a line break, unbalanced braces): the box without it, not an error box)
            if (title !== null) {
              const t = title.replace(/\\[{}&#%$_]/g, "");
              let d = 0; for (const c of t) { if (c === "{") d++; else if (c === "}" && --d < 0) break; }
              if (d !== 0 || /[&#]|\\\\/.test(t)) title = null;
            }
            s += title === null ? "\\fbox{" + body + "}" : "\\boxed{\\begin{array}{c}\\text{" + title + "}\\\\\\hline\\text{" + body + "}\\end{array}}";
            i = k;
          }
          break;
        }
        case "g": s += "{" + this.mathStr(n.kids, row) + "}"; break;
        case "e": {
          if (KATEX_ENVS.has(n.env)) { s += "\\begin{" + n.env + "}" + this.mathStr(n.kids, row) + "\\end{" + n.env + "}"; break; }
          // (a tabular in a formula: as written, for the math fix-ups' chunk to make an array of text cells (mathfix.mjs);
          //  without it, KaTeX's error, which asks for the chunk)
          if (/^tabular[*x]?$/.test(n.env)) { s += "\\begin{" + n.env + "}" + this.mathStr(n.kids) + "\\end{" + n.env + "}"; break; }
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
        case "s": s += n.cmd === "footnote" ? "\\text{$^{" + this.mathNote(n) + "}$}" : this.mathStr(n.kids, row); break;
        case "SN": case "NC": case "C+": case "C": this.ctrNode(n); break;
        case "v": s += "\\texttt{" + n.text.replace(/[\\{}$&#^_%~]/g, (c) => "\\" + (c === "\\" ? "backslash " : c === "~" ? "textasciitilde " : c === "^" ? "textasciicircum " : c)) + "}"; break;
        case "K": this.counterTarget(n); break;
        // (\numberthis's \addtocounter{equation}{1}\tag{\theequation}, stepped before the tag is filled in)
        case "L": if (row?.live) this.setTarget(this.eqText(), row.live, "equation"); this.label(n.key); break;
        // (a reference's text as text; a \tag's own TeX, which mathRef marks, kept as written (\tag{$H_0$}: H with its subscript))
        case "nm": docNames.mark(this, n); break;
        case "R": { this.cited(n); if (n.as) i = this.aliases(nodes, i, { st: {} }); n.names = this.nm; s += "\\text{" + this.refTex(n) + "}"; break; }
        case "S": {
          const st = show.stateOf(this.sageStates, n.n, n.it, this.opts.run);
          this.sageSeen(n.n); this.magmaUsed(n.it);
          if (st.s === "error" || st.s === "blocked") this.mathFails.push({ st, n: n.n + 1 });
          else if (st.s === "stale" && n.it.mode === "sage") this.mathStale ||= show.staleTitle(st);
          s += show.mathPart(st, n.it); break;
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
    if (!mathfix && (undef.length || h.includes(KATEX_ERROR))) this.needMath = true;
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
    return marked + show.mathFailHtml(f, esc);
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

  // (a counter set or added to (\setcounter, \addtocounter): the renderer's own numbering follows it; enumi..enumiv,
  //  the enclosing enumerate of that depth)
  // (from: another counter's value, a theorem's, which only the renderer has: \setcounter{old}{\value{thm}} and back)
  // (a counter's step, its set, or a new one the renderer counts too, with what it is reset within; in a formula as well)
  ctrNode(n) {
    if (n.t === "C+") { this.stepCtr(n.name); return; }
    if (n.t === "SN") { (this.snaps ??= new Map()).set(n.id, this.counterText(n.text)); return; }
    if (n.t === "NC") {
      if (n.v !== undefined) this.ctr[n.name] = n.v;
      if (n.within) { this.subs[n.within] = [...(this.subs[n.within] ?? []).filter((x) => x !== n.name), ...(n.off ? [] : [n.name])]; (this.cut ??= {})[n.within + ">" + n.name] = n.off; }
      return;
    }
    let v = n.from === undefined ? n.v : this.ctrVal(n.from);
    if (v === undefined) return;
    if (n.add) { if (n.name === "page" && this.ctr.page === undefined) return; v += this.ctrVal(n.name) ?? 0; }
    if ((Object.hasOwn(this.ctr, n.name) && !Object.hasOwn(this.thms, n.name)) || n.name === "page") this.ctr[n.name] = v;
    // (a theorem's own counter, numbered here; one that shares another's has none, as LaTeX's \newtheorem{b}[a])
    if (n.add !== undefined && Object.hasOwn(this.thms, n.name) && (this.thms[n.name].shared || n.name) === n.name && !this.thms[n.name].star) this.ctr[n.name] = v;
    // (secnumdepth: which levels are numbered, as in LaTeX: 0 none below chapter, 4 and 5 \paragraph and \subparagraph)
    if (n.name === "secnumdepth") this.secnumdepth = v;
    if (n.name === "tocdepth") this.tocdepth = v;
    if (n.name === "sb@matter") this.matter = v;   // (the matter switches of the classes that have them: 0 the main matter, 1 the front, 2 the back)
    const L = this.enumOf(n.name);
    if (this.target.kind === "algline" && /^AL[GC]@line$/.test(n.name)) this.target = { ...this.target, text: String(v) };   // (a pseudocode line's own number: a \label after it has the new one)
    if (L) L.n = v; else if (/^enum/.test(n.name) || n.name in (this.savedCtr ?? {})) (this.savedCtr ??= Object.create(null))[n.name] = v;
  }
  // ---- the walk
  // (each walk is a group in TeX's sense, an argument, a cell, an environment, the body: a \refstepcounter's target set
  //  in it ends with it)
  walk(nodes, ctx, flow) {
    const t0 = this.target;
    try { this.walk1(nodes, ctx, flow); } finally { this.groupTarget(t0); }
  }
  // (a walk that is a TeX group, braces or a command's argument: the \tikzset in it ends with it, as with an environment)
  group(nodes, ctx, flow) { const ts = this.tikzStyles, tb = this.tikzBytes, fk = this.floatKind; this.walk(nodes, ctx, flow); this.tikzStyles = ts; this.tikzBytes = tb; this.floatKind = fk; }
  // (a name as it prints with the node n, HTML, `en` in English; with what follows it, unless it is empty)
  name(n, k, en, after = "") { const x = n.nms?.[k + "name"], h = x ? this.inline(x, { st: {} }) : en; return h && h + after; }
  autoText(L, num, r) {
    const k = L.auto ?? this.thms[L.kind]?.shared ?? L.kind, d = AUTO[k];
    if (this.cls === "beamer") return num;
    return docNames ? docNames.auto(this, k, num, r.names ?? this.nm, r.key) : d ? d + " " + num : num;
  }
  loaded(kind, name) { return this.loads.has(kind + ":" + name); }
  // (each environment ended by another's \end, or by \end{document}, in the body: said where the \end is, with its
  //  \begin's line, the "bpos" marker's (moved with the text when a run reuses it). Found before the walk, in reading
  //  order, so one inside an environment the walk draws from its source (equation, picture) is said too. A \numexpr's
  //  error likewise, in the preamble (pre) too)
  envEnds(nodes, pre) {
    let at = this.lastPos, file = this.lastFile;
    const go = (list) => {
      for (const n of list) {
        if (n.p !== undefined) at = n.p;
        if (n.fp !== undefined) file = n.fp;
        if (n.t === "err" && (n.code === "expr" || n.code === "envend" && !pre)) {
          if (this.problems.length - (this.nMathCmd || 0) >= 500) return;
          this.problems.push({ ...(n.code === "expr" ? { kind: "expansion", name: "\\numexpr: " + n.text } : { kind: "envend", name: String(n.name), end: String(n.text) }), ...(n.bm && typeof n.bm.at === "number" ? { bl: n.bm.at } : {}),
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
        case "box": i = boxCmds[n.cmd].call(this, nodes, i, ctx, flow); break;
        case "x": {
          const j = this.tok(nodes, i, ctx, flow);
          // (what it read went on to a later line, a formula's closing $ on the next one: what follows is there)
          for (let k = i + 1; k <= j && k < nodes.length; k++) { const x = nodes[k]; if (x.p !== undefined) this.lastPos = x.p; if (x.fp !== undefined) this.lastFile = x.fp; }
          i = j; break;
        }
        case "g": { const t0 = this.target, e0 = this.listSt; this.group(n.kids, Object.assign({}, ctx, { st: Object.assign({}, ctx.st) }), flow); this.groupTarget(t0); this.listSt = e0; break; }
        case "fmt":
          // (an \edef's counter, footnote@3: its value where it was defined)
          n.tpl?.replace(/(\w+)@\d+(?=[ }]|$)/g, (m, c) => { if (!Object.hasOwn(this.ctr, m) && Object.hasOwn(this.ctr, c)) this.ctr[m] = this.ctr[c]; });
          this.fmt = Object.assign({}, this.fmt, { [n.name]: n.tpl }); if (n.tpl === null) delete this.fmt[n.name]; break;   // (null: LaTeX's own)
        case "amsthm": this.amsthm = true; break;
        case "glob": if (nodes[i + 1]?.t === "x") { this.glob = true; i = this.tok(nodes, i + 1, ctx, flow); this.glob = false; } break;
        case "K": this.counterTarget(n); break;
        case "SN": case "NC": case "C+": case "C": this.ctrNode(n); break;
        case "e": {
          const t0e = this.target, e0 = this.listSt, ts = this.tikzStyles, tb = this.tikzBytes;
          try { this.env(n, ctx, flow); } catch (err) { this.stats.renderErrors = (this.stats.renderErrors || 0) + 1; flow.block('<div class="placeholder">[could not render this ' + esc(n.env) + " environment: " + esc(String((err && err.message) || err).slice(0, 120)) + "]</div>"); }
          this.groupTarget(t0e); this.tikzStyles = ts; this.tikzBytes = tb;
          if (n.user || !this.isList(n.env)) this.listSt = e0;   // (a list leaves its own: list)
          break;
        }
        case "s": this.sec(n, ctx, flow); break;
        // (\verb*: its spaces shown, as LaTeX prints them, ␣)
        case "v": flow.html('<code class="verb">' + esc(n.star ? n.text.replace(/ /g, "\u2423") : n.text) + "</code>", ctx.st); break;
        case "V":
          if (n.it) { this.sageSeen(n.n); this.magmaUsed(n.it, n.env); flow.block(show.blockHtml(show.stateOf(this.sageStates, n.n, n.it, this.opts.run), n.it, esc, n.n + 1)); break; }
          if (UNSUPPORTED_ENVS.has(n.env)) { flow.block('<pre class="verbatim code">' + esc(n.text) + '</pre><div class="sagestate"><span class="sagechip s-notrun">' + esc(n.env) + " is not supported in this preview: not run</span></div>"); break; }
          if (n.env !== "comment" && !n.env.startsWith("filecontents")) flow.block('<pre class="verbatim' + (n.env === "lstlisting" || n.env === "minted" ? " code" : "") + '">' + esc(n.text) + "</pre>"); break;
        case "L": if (!this.ov || this.overlayLabel(n.spec, ctx)) this.label(n.key); break;
        case "R": this.cited(n); if (n.as) i = this.aliases(nodes, i, ctx); flow.html(this.refPh(n), ctx.st); break;
        case "S": this.sageSeen(n.n); this.magmaUsed(n.it); flow.html(show.inlineHtml(show.stateOf(this.sageStates, n.n, n.it, this.opts.run), n.it, esc, (l) => this.math(l, false), n.n + 1), ctx.st); break;
        case "own": if (this.inPreamble && n.kind === "command") this.prePush({ kind: "precommand", name: n.name, ...this.where() }); else this.problem(n.kind ?? "own", n.name); break;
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
          if (n.code === "envend" || n.code === "expr") break;
          // (a \documentclass whose class is neither TeX Live's nor a file beside the .tex: said, in the preamble too)
          if (n.code === "class") { if (this.problems.length < 500) this.problems.push({ kind: "class", name: String(n.name), ...this.where(), why: String(n.text || "") }); break; }
          // The preamble discards text, including the error chip. Keep a package command's collision.
          if (this.inPreamble && n.code === "already-defined" && (n.pkg || algorithms?.ownsCommand(this, n.name))) {
            this.prePush({ kind: "redefined", name: n.name, ...this.where() }); break;
          }
          // (a half-typed argument: what was read, then a note; LaTeX would say "Paragraph ended before \x was complete")
          this.problem(n.code === "runaway" ? "runaway" : "redefined", n.name);
          if (n.code === "runaway") { const tx = String(n.text || "").replace(/\s+$/, ""); flow.html('<span class="unk errchip" title="LaTeX: Paragraph ended before \\' + esc(n.name) + ' was complete">\\' + esc(n.name) + esc(tx.length > 40 ? tx.slice(0, 40) + "…" : tx) + " not finished</span>", ctx.st); break; }
          flow.html('<span class="unk errchip" title="LaTeX would stop here">\\newcommand: \\' + esc(n.name) + " is already defined</span>", ctx.st); break;
        // (natbib's options: numbers (its entries numbered, whatever label BibTeX gave), sort and compress (a citation's
        //  numbers in order, and a run of three or more as a range))
        case "nm": docNames.mark(this, n); break;
        case "geom": (this.geom ??= []).push(String(n.opt || "")); break;
        // (and, for its author-year citations: super (numbers, superscript: not author-year), square, curly or angle
        //  brackets instead of round, comma instead of colon (";") between citations, longnamesfirst (a key's first
        //  citation with every author))
        // (opt null: a class loads natbib, its style unknown here)
        case "natbib": this.natAll = true; if (n.opt === null) break; if (natbib) this.natOpts(n.opt, n.more); else this.needNatbib = true; break;
        // (a package the preview neither draws nor ignores: a "package" problem at its \usepackage, preamble or not,
        //  made exact by check (packages.ts classify): not found, or not supported yet)
        //  (a harmless one: "quietpackage", never said, so that check knows a command may be its)
        //  (one beside the .tex, or not yet looked for by the host: "quietpackage" too: the document's own, or maybe)
        case "lists": this.needLists = true; break;
        case "pkg": this.amsEq ||= mayLoadAms("pkg", n.names); this.leqno = n.left; if (n.names.includes("amsthm")) this.amsthm = true;
          if (n.names.includes("enumitem") || n.names.includes("enumerate")) this.needLists = true;
          if (/(^|,)\s*shortlabels\s*(,|$)/.test(n.opt ?? "")) this.loads.add("opt:shortlabels");
          for (const name of n.names) { this.loads.add("pkg:" + name); for (const p of impliedBy("pkg", name)) this.loads.add("pkg:" + p); }
          for (const name of n.names) if ((needsSaying(name) || HARMLESS.has(name)) && !this.pkgSaid.has(name)) {
          if (boxPackage(name, n.where)) {
            if (!this.boxEnv) this.needBoxes = true;
            continue;
          }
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
          if (mayLoadAms("cls", n.cls, n.opt)) this.amsEq = true; this.leqno = n.left; this.loads.add("cls:" + n.cls); for (const p of impliedBy("cls", n.cls, typeof n.opt === "string" ? n.opt : "")) this.loads.add("pkg:" + p); this.cls = n.cls; this.clsOpt = typeof n.opt === "string" ? n.opt : ""; this.komaPrefix(this.clsOpt); this.book = hasChapters(n.cls); this.koma = KOMA.test(n.cls); if (this.book) this.subs.chapter = [...(n.cls === "amsbook" ? [] : ["equation"]), "figure", "table", "footnote", "lstlisting", "listing"]; this.secnumdepth = depthOf(n.cls);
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
          this.displayMath(r.m, flow);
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
    if (name === "the") { let q = i + 1; while (this.isSp(nodes[q])) q++; const nm = this.csName(nodes[q]);
      if (nm && this.lenNames.has("\\" + nm)) { flow.html(this.theLen(nm, ctx), ctx.st); return q; } }
    if (this.exam) { const j = this.exam.command(name, nodes, i, ctx, flow); if (j != null) return j; }
    // (n.own: the document's own words of a pseudocode row, for its layout alone)
    if (!this.draws(name)) { this.unk(name, flow, st); return i + (n.own || 0); }
    if (name.startsWith("\u0001")) { flow.text(name === "\u0001~" ? " " : name.slice(1), st); return i; }
    if (name === "par") { if (!flow.runs && flow.afterDisplay) flow.noindent = false; flow.afterDisplay = false; flow.par(); flow.hang = null; return i; }
    if (name === "[") { const r = this.mathUntil(nodes, i, (x) => this.csName(x) === "]"); if (!r.closed) this.unclosedMath("\\[", r.m, true, flow, ctx); else this.displayMath(r.m, flow, true); return r.j; }
    if (name === "(") { const r = this.mathUntil(nodes, i, (x) => this.csName(x) === ")"); if (!r.closed) this.unclosedMath("\\(", r.m, false, flow, ctx); else flow.html(this.math(this.mathStr(r.m), false), st); return r.j; }
    if (Object.hasOwn(CMDS, name)) return CMDS[name].call(this, nodes, i, ctx, flow);
    if (Object.hasOwn(SIZES, name)) { st.size = SIZES[name]; return i; }
    if (Object.hasOwn(TEXT_SYMBOLS, name)) { flow.text(TEXT_SYMBOLS[name], st); return i; }
    // (a journal's abbreviation, under the class that defines it: mnras's or AASTeX's forms; elsewhere unknown, as in LaTeX)
    if (this.journal(name, flow, st)) return i;
    if (Object.hasOwn(ACCENTS, name)) {
      const [a, j] = this.arg(nodes, i);
      let base = this.str(a).replace(/^\{|\}$/g, "");
      if (base === "\\i " || base === "\\i") base = "ı"; if (base === "\\j " || base === "\\j") base = "ȷ";
      if (!base) { flow.text(Object.hasOwn(SPACING_ACCENTS, name) ? SPACING_ACCENTS[name] : "", st); return j; }
      flow.text((base + ACCENTS[name]).normalize("NFC"), st); return j;
    }
    if (LENGTHS.has(name) || this.lenNames.has("\\" + name)) return this.lengthAssign(nodes, i, ctx);
    if (NOOP.has(name)) return i;
    if (Object.hasOwn(GOBBLE, name)) { let j = i; const [no, nm] = GOBBLE[name]; [, j] = this.star(nodes, j); for (let k = 0; k < no; k++) [, j] = this.opt(nodes, j); for (let k = 0; k < nm; k++) [, j] = this.arg(nodes, j); return j; }
    if (Object.hasOwn(this.macros, "\\" + name)) { flow.html(this.math(this.mathStr([n]), false), st); return i; }
    this.unk(name, flow, st);
    // (\the\textwidth: the value the preview doesn't keep, \the said; the register is \the's, not an assignment, so the
    //  text after it, \the\textwidth 10pt B, stays)
    if (name === "the") { let k = i + 1; while (k < nodes.length && this.isSp(nodes[k])) k++; const r = nodes[k]; if (r && r.t === "x" && isCs(r.v) && LENGTHS.has(this.I.name(r.v))) return k; }
    return i + (n.own || 0);
  }
  // The text command capability shared by tok() and array templates. Delimiter closers are consumed
  // by their opening math command; \the's following length is consumed by tok's fallback below.
  draws(name) {
    return name.startsWith("\u0001") || ["par", "(", ")", "[", "]", "the"].includes(name)
      || Object.hasOwn(CMDS, name) || Object.hasOwn(SIZES, name) || Object.hasOwn(TEXT_SYMBOLS, name)
      || Object.hasOwn(ACCENTS, name) || NOOP.has(name) || LENGTHS.has(name) || this.lenNames.has("\\" + name) || (JOURNAL_NAMES.has(name) && !!journalFamily(this.cls))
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
  // \[..\] (tags) and $$..$$. A \tag in \[..\] is its labels' text, as in equation*; amsmath has none in $$..$$, where
  // LaTeX stops at it and a label is the section's
  displayMath(m, flow, tags) {
    const row = {}, before = this.target, had = this.labelKeys.length;
    if (tags) this.carried = null;
    let src = this.rowStr(m, row); const id = tags && row.tag ? this.nid("eq") : "";
    if (id) { this.tagLabels(src, had, id, before); }
    flow.par();
    flow.block('<div class="dmath"' + (id && ' id="' + id + '"') + ">" + this.math(src, true) + "</div>");
    flow.noindent = true; flow.afterDisplay = true;
  }
  eqNumber() { this.stepCtr("equation"); return this.eqText(); }
  // (what it would be)
  eqNext() { const n = this.ctr.equation; this.ctr.equation = step(n || 0); const t = this.eqText(); this.ctr.equation = n; return t; }
  eqText() { return this.ctrText("equation"); }
  // (an equation's, a float's or a footnote's number now, not stepped: the document's own format's (evalFmt), or
  //  LaTeX's; it may hold TeX, numHtml)
  ctrText(c) {
    const f = Object.hasOwn(this.fmt, "the" + c) ? this.evalFmt("the" + c, {}, true) : null;
    return f ?? this.numPre(c) + this.ctr[c];
  }
  // (what LaTeX's own number of an equation or a float begins with: a chapter's, as each class prints it: amsbook none;
  //  book and report none before chapter 1; KOMA's none in the front and back matter, its equations 0.1 before chapter 1;
  //  memoir's figures and tables none in the front and back matter, else 0.1)
  numPre(c) {
    const eq = c === "equation", ch = this.ctr.chapter > 0, main = !this.matter;
    return this.book && this.cls !== "amsbook" && !/^(mp)?footnote$/.test(c) && (this.koma ? main && (eq || ch) : this.cls === "memoir" && !eq ? main : ch) ? this.numOf("chapter") + "." : "";
  }
  numHtml(s) { return /[\\$]/.test(s) ? this.labelHtml(s, false) : esc(s); }
  chapNum() { return this.appendix && this.book ? Alph(this.ctr.chapter) : String(this.ctr.chapter); }
  secNum(level) {
    const parts = [];
    for (let l = this.secTop(); l <= level; l++) {
      const v = this.ctr[SEC_NAMES[l]];
      parts.push(l === (this.book ? 0 : 1) && this.appendix && this.cls !== "beamer" ? Alph(v) : String(v));
    }
    return parts.join(".");
  }
  // (KOMA's chapterprefix; appendixprefix before \appendix is chapterprefix from there on, after it the same option)
  komaPrefix(o) { for (const [, k, v] of o.matchAll(/(chapter|appendix)prefix\b\s*(?:=[\s{]*(\w+))?/g)) this[k === "chapter" || this.appendix ? "kpre" : "kap"] = !/^(false|no|off)$/.test(v); }
  // (amsbook's sections, and scrbook's in the front and back matter, without their chapter's number)
  secTop() { return this.book && this.cls !== "amsbook" && !(this.koma && this.matter) ? 0 : 1; }

  // ---- sectioning, captions, footnotes
  sec(n, ctx, flow) {
    if (this.fm && this.fmSec(n, ctx, flow)) return;
    // (in a title's field a \footnote is a note of the title's, marked as \thanks's; not in the journal classes, and amsbook's is a
    //  footnote of its title page)
    if (n.cmd === "footnote" && (!this.inTF || n.short || this.fm || this.cls === "amsbook")) return this.footnote(n, ctx, flow);
    if (n.cmd === "footnotetext") return this.footnote(n, ctx, flow);
    if (n.cmd === "caption") return this.caption(n, ctx, flow);
    // (\thanks: its note with the first page's notes (titleNotes), marked (thanksOrder) in the order \maketitle prints
    //  them; unmarked in the AMS classes, as their output has it)
    // (given in the text after the title: LaTeX's own \maketitle, and most classes', has ended \thanks, so its words are
    //  text; tufte's is a note there; LATE_THANKS: the classes that keep it, for the next title; text too in
    //  what amsart and amsproc print at the end)
    if (n.cmd === "thanks" && (this.titleOff() || (this.amsIn && this.cls !== "amsbook") || (this.titleSeen && !this.inTF && !LATE_THANKS.test(this.cls) && !this.titling()))) {
      if (/^tufte-/.test(this.cls)) this.footnote({ ...n, cmd: "footnote" }, ctx, flow); else this.walk([{ t: "g", kids: n.kids }], ctx, flow);
      return;
    }
    // (outside the title's fields its mark is the next footnote's number, its note's the symbol of that number)
    if (n.cmd === "thanks" || n.cmd === "footnote") {
      const T = this.meta.thanks, k = T.push("") - 1, was = this.target; this.setTarget("\ufdd0" + k + "\ufdd0", "", "footnote");
      const [h, ks] = this.captured(() => this.citing(this.inTF ? (n.cmd === "footnote" && this.inTF.f === "dedicatory" ? this.citeTo : [this.inTF[1]]) : this.titleSeen || /^scr/.test(this.cls) ? this.citeTo : this.titleCites("thanks", 1), () => this.inline(n.kids, ctx))), own = !/^(ams|acmart)/.test(this.cls);
      T[k] = h; this.metaSage.thanks[k] = ks; this.target = was;
      // (before the title in the preamble, or with KOMA's or authblk's fields, it is one of a field not read here)
      const other = own && !this.inTF && !this.titleSeen && (this.inPreamble || /^scr/.test(this.cls) || this.loaded("pkg", "authblk"));
      if (other) (this.meta.tf[/^scr/.test(this.cls) ? "other" : "institute"] ??= []).push(k);
      if (!this.inTF && !other) { if ((this.loose[k] = own ? ++this.ctr.footnote : 0)) flow.html("<sup>" + this.noteMark(this.ctr.footnote, false)[0] + "</sup>", ctx.st); }
      else if (!this.ams()) flow.html("<sup>\ufdd0" + k + "\ufdd0</sup>", ctx.st);
      return;
    }
    const level = SEC_LEVEL[n.cmd], ams = this.ams() && n.runin === undefined;
    // (\@startsection's afterskip by a length of the document's, \gap or -\gap: run in where its value isn't above zero)
    const runin = n.gap ? this.gapRunin(n.gap, ctx, n.runin) : n.runin;
    let num = "", numbered = false, hide = false;
    if (n.cmd === "part") { if (!n.star) { this.stepCtr("part"); num = this.numOf("part"); numbered = true; } }
    // (a heading \@startsection numbers by a counter of its own: that number, the renderer's counters untouched)
    else if (n.num !== undefined) num = this.counterText(n.num);
    // (a numbered heading only to secnumdepth, as LaTeX's \@sect: past it, its counter not stepped either, so a
    //  \paragraph before \setcounter{secnumdepth}{4} doesn't count for the one after)
    // (\@startsection's own level, when it gives one, the level numbering goes by: \@startsection{paragraph}{2} numbered
    //  at secnumdepth 3, as \paragraph's number 0.0.0.1)
    // Beamer counts even \section* and continues decimal section numbers in the appendix.
    // (\frontmatter and \backmatter: a chapter there unnumbered (demo-machine: nonum), the sections in it numbered under
    //  the chapter counter as it stands, as book's output has them)
    else if ((this.cls === "beamer" && n.cmd === "section") || (!n.star && ((hide = (n.lvl ?? level) > this.secnumdepth) ? this.cls === "amsbook" && !level : !n.nonum))) {
      this.stepCtr(n.cmd);
      // (the document's own format for this level or one above it, \thesection as \Roman{section}: filled in from the
      //  renderer's counters, an empty one an empty number; else, or when it can't be read, the class's)
      if (!n.star && (this.book || level >= 1)) { num = this.numOf(n.cmd); numbered = true; }
    }
    // (KOMA's unnumbered chapter, not a starred one: the counters below it from 0 all the same)
    else if (this.koma && !n.star && !level) this.resets("chapter");
    if (n.cmd === "chapter" && this.book) {
      this.flushFootnotes(flow);
      // (report's and book's \chapter start a new page, as LaTeX's \clearpage; book's blank left-hand page before it
      //  isn't drawn, as no page without ink is)
      if (this.cls === "report" || this.cls === "book") { flow.pageBreak(); this.col = 1; }
    }
    const id = this.nid("sec");
    // (a starred heading, or one past secnumdepth, inherits the last number but has its own link destination)
    if (num || numbered) { this.setTarget(num, id, n.cmd); if (num === "") this.target.empty = true; }
    // (hyperref's \autoref: "Appendix" for the top level after \appendix; a starred heading by its level, with the last number)
    if (!num) this.target = { ...this.target, id, auto: n.cmd === "chapter" ? "chapter" : "section" };
    else if (this.appendix && n.cmd === (this.book ? "chapter" : "section")) this.target.auto = "appendix";
    if (hide) num = "";   // (amsbook's chapter past secnumdepth: counted, not printed)
    const [sh, title] = this.listed(n.star && !/^(ams(art|proc|book)$|revtex4)/.test(this.cls) ? null : this.cites.toc, this.listLevel(n.cmd), n, ctx);
    this.labelName = noHt(title);
    // (an unstarred part says "Part" with its numeral, which TeX leaves empty at 0 or less)
    if (n.cmd === "part") flow.block('<h1 class="part" id="' + id + '">' + (!n.star ? '<div class="partnum">' + this.name(n, "part", "Part", " ") + num + "</div>" : "") + title + "</h1>");
    // (KOMA's chapter: its number alone, beside the title, without chapterprefix or an appendix's appendixprefix; so
    //  amsbook's back matter's)
    else if (n.cmd === "chapter") {
      const bare = this.koma ? !this.kpre : this.cls === "amsbook" && this.matter > 1;
      flow.block('<h1 class="chapter" id="' + id + '">' + (!num ? "" : bare ? '<span class="secnum">' + esc(num) + "</span>" : '<div class="chapnum">' + (this.appendix ? this.name(n, "appendix", "Appendix", " ") : this.name(n, "chapter", "Chapter", " ")) + esc(num) + "</div>") + title + "</h1>");
    }
    // (a run-in heading: \paragraph's, and any \@startsection's with an afterskip not above zero; in the AMS classes
    //  every level below \section, its number and its title each closed by a period, as amsart's output has them)
    else if (runin ?? level >= (ams ? 2 : 4)) { flow.par(); flow.html('<span class="runin" id="' + id + '">' + (num ? esc(num) + (ams ? ". " : " ") : "") + title + (ams && /[^.,;:?!\s]$/.test(title.replace(/<[^>]*>/g, "").trim()) ? "." : "") + "</span> ", ctx.st); }
    else flow.block("<h" + (level + 1) + ' id="' + id + '">' + (num ? '<span class="secnum">' + (ams && this.cls !== "amsbook" && this.appendix && level === 1 ? this.name(n, "appendix", "Appendix", " ") : "") + esc(num) + (ams ? "." : "") + "</span>" : "") + title + "</h" + (level + 1) + ">");
    // (the contents: a heading's short form if it has one; a starred heading only in the AMS classes)
    this.lastSec = id;
    if (!n.star || this.ams()) this.tocAdd(level, num, n.star ? title : sh ?? title, id);
    flow.noindent = true;
  }
  tocAdd(level, num, title, id, to = this.toc) { to.push({ level, num, title: noHt(title), id }); }
  // (a note's mark for the number v, [HTML, plain text, TeX for \text{} in math]: the number, a minipage's lettered, nothing
  //  at 0; where the document gives \thefootnote or in a minipage \thempfootnote, that format, read by engine/refnames.mjs)
  noteMark(v, mini = this.inMini) {
    const c = mini ? "mpfootnote" : "footnote", own = mini ? (v > 0 ? alph(v) : "") : this.numPre("footnote") + v, f = this.fmt["the" + c];
    if (f == null) return [own, own, own];
    if (!refNames) { this.needRefNames = true; return [own, own, own]; }
    return this.noteFmt(c, v, own, f);
  }
  // (\footnote, and \footnotetext, the note alone, with the counter as it stands, as \footnotemark left it)
  footnote(n, ctx, flow) {
    if (this.inShort) return;
    // (\footnote[n]: that number, signed, within TeX's limit, the counter not stepped, as in LaTeX; anything else (TeX
    //  would read its leading number and set the rest as text, \footnote[2a] as 2 and a stray "a") the counter, and said)
    const opt = n.short ?? "", num = /^\s*[+-]?\d+\s*$/.test(opt), text = n.cmd === "footnotetext";
    if (!num && opt.trim()) this.problem("footnote", "\\" + (text ? "footnotetext" : "footnote") + "[" + opt.trim().slice(0, 40) + "]: not a number; TeX would read its leading digits and set the rest as text");
    // (in a minipage, its own notes: lettered, a, b, from the minipage's counter, no letter at 0, set at its foot; the
    //  page's counter untouched. A number given is printed in the document's own \thefootnote too)
    const c = this.inMini ? "mpfootnote" : "footnote";
    if (!num && !text) this.stepCtr(c);
    const v = num ? Math.max(-2147483647, Math.min(2147483647, +opt)) : this.ctr[c], [k, plain, tex] = this.noteMark(v), id = this.nid("fn");
    const save = this.target;
    this.setTarget(plain, id, "footnote"); if (k === "") this.target.empty = true;
    // (a mark with math or an escaped character: a \ref typesets it, as an equation's \tag)
    if (/[\\$]/.test(tex)) this.target.tex = tex;
    const f = new Flow(false);
    this.group(n.kids, Object.assign({}, ctx, { st: { al: "" } }), f);
    this.fnotes.push({ k, tex, id, html: f.finish().join(""), tf: !!this.inTF });
    this.target = save;
    if (!text && k !== "") flow.html('<sup class="fnref"><a href="#' + id + '">' + k + "</a></sup>", ctx.st);
  }
  // (a title field's \thanks: the field's own notes, replaced when the field is (an article's second \author), added to
  //  when it adds (amsart's))
  fieldThanks(field, fn, add = false) {
    const k0 = this.meta.thanks.length, T = this.cites.tf, c = [new Map(), new Map()]; this.inTF = Object.assign(c, { f: field }); this.citing([this.fmSink ?? c[0]], fn); this.inTF = null;
    T[field] = add ? (T[field] ?? []).concat([c]) : [c];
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
  // (a title printed on a page of its own: book's, report's and KOMA's two, article's with the titlepage option; its
  //  notes are that page's, numbered (KOMA's by the footnote symbols), before the body)
  // (amsbook's title is a page of its own whatever its options: its notitlepage changes nothing, as pdfLaTeX's two pages)
  titlePage() { const o = String(this.clsOpt || ""); return this.cls === "amsbook" || (!/\b(notitlepage|titlepage=(false|no|off))\b/.test(o) && (/^(book|report|scrbook|scrreprt)$/.test(this.cls) || /\btitlepage\b/.test(o))); }
  // (whether a \maketitle prints a title block: beamer's with only an institute or a date too, llncs's always, the AMS classes' with any of their own parts)
  hasTitle(m) { return (this.ams() && (m.dedicatory || m.subjclass || m.keywords || (this.cls === "amsbook" && (m.info || m.tr)))) || m.title || m.author || m.subtitle || this.cls === "llncs" || (this.cls === "beamer" && (m.institute || m.date) !== ""); }
  // (a title block's place, and the title's fields as they are there, today's date in the language there: a later \title is
  //  the next \maketitle's)
  titleMark(flow, base = this.ctr.footnote) {
    const m = this.meta, t = { ...m, tf: { ...m.tf }, from: this.tkFrom, to: m.thanks.length, base, fmt: this.fmt, ctr: { ...this.ctr }, appendix: this.appendix, sage: { ...this.metaSage } };
    this.titles.push(t);
    // (the fields' citations in their order, then their notes', unless the class prints none; in amsart and amsproc the notes'
    //  first: amsart's date, the subject classes, the key words, \thanks; amsbook's addresses on the title page, its notes after it;
    //  titling prints the title and the date only)
    const at = (k, ...fs) => fs.flatMap((f) => (this.cites.tf[f] ?? []).map((c) => [0, c[k]])), ams = this.ams(), K = ["subjclass", "keywords"], T = ["title", "subtitle", "author", "institute"], N = [...T, "date", "thanks"];
    if (this.hasTitle(m)) { this.citeHere(ams && this.titling() ? [...at(0, "title", "date"), ...at(1, "title", "date")] : this.cls === "amsbook" ? [...at(0, ...T, "info", "dedicatory", ...K, "translator"), ...at(1, "thanks", ...T, "info", "dedicatory", "translator")] : ams ? [...at(0, ...(this.cls === "amsart" ? ["date"] : []), ...K), ...at(1, ...N), ...at(0, ...T, "dedicatory")] : [...at(0, ...T, "date"), ...(this.noNotes?.() ? [] : at(1, ...N))], 0); delete this.cites.tf.thanks; this.tkFrom = t.to; delete m.tf.other; }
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
    this.inKw = true; const h = this.citing(this.ams() && !this.titleSeen ? this.titleCites(/^K/.test(label) ? "keywords" : "subjclass") : this.citeTo, () => this.inline(a, ctx)); this.inKw = false;
    if (!this.titleSeen || /^(acmart|beamer)$/.test(this.cls)) set(h);
    else flow.block('<div class="keywords"><b>' + label + "</b> " + h + "</div>");
  }
  // (the title's notes end the title's page: at the first page break or footnote flush after \maketitle, once)
  titleNotesHere(flow) { if (this.titleSeen && !this.tnOut && !this.tnHold && this.cls !== "beamer") { this.tnOut = true; const k = this.titles.length - 1; if (k >= 0 && this.titleNotes(this.titles[k])) flow.block("\u0001TN" + k + "\u0002"); } }
  flushFootnotes(flow) {
    // (the paragraph first: a page break it holds ends its page, and that page's notes are set there, once)
    if (!flow.inline) flow.par();
    // (the title's notes (\thanks; the AMS classes' date, subject classes and key words) ahead of the first page's
    //  footnotes: titleNotes, once the title is known; never at a minipage's foot)
    if (!this.inMini) this.titleNotesHere(flow);
    if (this.fnotes.length) this.notesOut(flow);
  }
  notesOut(flow) {
    const fs = this.fnotes; this.fnotes = [];
    flow.block('<div class="footnotes">' + fs.map((x) => '<div class="fn" id="' + x.id + '">' + (x.k === "" ? "" : "<sup>" + x.k + "</sup> ") + x.html.replace(/^<div class="p[^"]*">|<\/div>$/g, "") + "</div>").join("") + "</div>");
  }
  // (a heading's or a caption's short form, typeset, or null, and what follows it in the title; a label or a footnote in
  //  it is the title's to make)
  shortOf(n, ctx) {
    const s = n.kids[0];
    if (s?.cmd !== "short") return [null, n.kids];
    this.inShort = true; try { return [this.inline(s.kids, ctx), n.kids.slice(1)]; } finally { this.inShort = false; }
  }
  // (\caption*: no number and no line in the list of figures with the caption package, a class that loads it, or in a
  //  longtable; elsewhere its * is text, as LaTeX prints it)
  caption(n, ctx, flow) {
    const fl = this.floatKind || "figure", id = this.nid(fl);
    const bare = n.star && (this.inLong || /^(acmart|achemso|beamer)$/.test(this.cls) || ["caption", "subcaption", "subfig"].some((p) => this.loaded("pkg", p)));
    let num = "";
    if (!bare) {
      if (!(this.inLong && fl === "table") && (!this.contd || !this.ctr[fl])) this.stepCtr(fl);
      this.contd = false;
      num = fl === "algorithm" ? String(this.ctr[fl]) : this.ctrText(fl);
      this.setTarget(num, id, fl, true);
    }
    const [sh, h] = this.listed(n.star ? null : this.cites[fl] ?? [], this.listLevel(), n, ctx), text = (n.star && !bare ? "* " : "") + h;
    if (!bare) { this.labelName = noHt(text); if (!this.inSub) this.floatLine(fl, num, sh ?? text, id); }
    flow.block('<div class="caption" id="' + id + '">' + (bare ? "" : '<span class="capnum">' + (CAPS[fl] && fl !== "table" ? CAPS[fl] + " " : this.name(n, fl === "table" ? fl : "figure", fl === "table" ? "Table" : "Figure", " ")) + this.numHtml(num) + (docNames?.sep(this) ?? ":") + "</span> ") + text + "</div>");
  }
  // (a line of the list of figures or of tables, drawn where \listoffigures and \listoftables are)
  floatLine(kind, num, title, id) { this.tocAdd(1, num, title, id, (this.floatLines ??= {})[kind] ??= []); }

  // ---- environments
  env(n, ctx, flow) {
    const f = FLOATS.exec(n.env)?.[1], save = [this.floatKind, this.contd, this.inLong, this.inSub];
    if (f) { this.floatKind = f; this.contd = false; this.inLong = n.env === "longtable"; }
    if (/^sub(figure|table)$/.test(n.env)) this.inSub = true;
    try { this.env1(n, ctx, flow); } finally { [this.floatKind, this.contd, this.inLong, this.inSub] = save; }
  }
  env1(n, ctx, flow) {
    const env = n.env;
    const c2 = Object.assign({}, ctx, { st: Object.assign({}, ctx.st) });
    if (this.fm && !n.user && this.fmEnv(env, n, c2, flow)) return;
    if (MATH_ENVS.has(env)) return this.mathEnv(n, ctx, flow);
    if (n.exam) return this.exam.list(n, c2, flow);
    if (this.isList(env)) return this.list(n, c2, flow);
    if (env === "subequations" && !n.user) return this.subequations(n, c2, flow);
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
          const f = new Flow(false), b = f.open("div", ' class="abstract"', '<div class="abshead">' + this.name(n, "abstract", "Abstract", ".") + "</div>"); this.walk(n.kids, c2, f); f.close(b);
          (this.abstracts ??= []).push(f.finish().join("")); flow.block("\u0001A" + (this.abstracts.length - 1) + "\u0002"); return;
        }
        const b = flow.open("div", ' class="abstract"', '<div class="abshead">' + this.name(n, "abstract", "Abstract", this.ams() ? "." : "") + "</div>"); this.walk(n.kids, c2, flow); flow.close(b); return;
      }
      case "proof": {
        if (this.ov && !this.noamsthm) return this.bblock(n, c2, flow, { proof: true });
        let kids = n.kids; let head = this.name(n, "proof", "Proof");
        const [o, j] = this.opt(kids, -1); if (o) { head = this.inline(o, ctx); kids = kids.slice(j + 1); }
        const b = flow.open("div", ' class="proof"');
        flow.html('<span class="proofhead">' + head + headStop(head) + "</span> ", c2.st);
        this.proofBody(kids, c2, flow);
        flow.close(b); return;
      }
      case "multicols": case "multicols*": {
        const [a, j] = this.arg(n.kids, -1); const k = Math.max(1, Math.min(6, parseInt(this.str(a), 10) || 2));
        const [o, j2] = this.opt(n.kids, j);
        if (o) this.walk(o, c2, flow);
        const b = flow.open("div", ' class="multicols" style="column-count:' + k + '"'); this.walk(n.kids.slice((o ? j2 : j) + 1), c2, flow); flow.close(b); return;
      }
      // (beamer's columns: engine/beamer.mjs)
      case "columns": case "column": if (this.columnEnv) { this.columnEnv(n, c2, flow); return; } this.needBeamer = true; break;
      case "lrbox": { const [a, j] = this.arg(n.kids, -1); this.saveBox(a, () => this.inline(n.kids.slice(j + 1), c2)); return; }
      case "minipage": {
        let j = -1; let pos = "c"; let o;
        [o, j] = this.opt(n.kids, j); if (o) pos = this.str(o).trim()[0] || "c";
        [o, j] = this.opt(n.kids, j); [o, j] = this.opt(n.kids, j);
        const [w, j2] = this.arg(n.kids, j); const width = this.miniCss?.(this.str(w), c2) || this.dim(w, ctx) || "100%"; c2.boxw = this.boxw(w, ctx); c2.pctw = undefined;
        const b = flow.open("div", ' class="minipage va-' + esc(pos) + '" style="width:' + width + '"');
        this.inMini = (this.inMini || 0) + 1;
        const notes0 = this.fnotes; this.fnotes = []; this.ctr.mpfootnote = 0;
        try { this.walk(n.kids.slice(j2 + 1), c2, flow); this.flushFootnotes(flow); } finally { this.inMini--; this.fnotes = notes0; }
        flow.close(b); return;
      }
      case "figure": case "figure*": case "table": case "table*": case "wrapfigure": case "wraptable": {
        let kids = n.kids; let cls = "float";
        if (env.startsWith("wrap")) { const [, j0] = this.opt(kids, -1); const [side, j1] = this.arg(kids, j0); const [w, j2] = this.arg(kids, j1); cls += " wrap-" + (/[lLiI]/.test(this.str(side)) ? "l" : "r"); kids = kids.slice(j2 + 1); c2.wrapW = this.dim(w, ctx); c2.boxw = this.boxw(w, ctx); c2.pctw = undefined; }
        else { const [, j] = this.opt(kids, -1); kids = kids.slice(j + 1); }
        c2.st.al = "c";
        const b = flow.open("div", ' class="' + cls + '"' + (c2.wrapW ? ' style="width:' + c2.wrapW + '"' : ""));
        this.walk(kids, c2, flow); flow.close(b); return;
      }
      case "tabular": case "tabular*": case "tabularx": case "longtable": {
        // (a longtable takes a table's number as it begins, with a \caption or without: its captions step nothing)
        if (env === "longtable") { this.stepCtr("table"); this.setTarget(this.ctrText("table"), this.target.id, "table", true); this.target.local = true; }
        return this.tabular(n, c2, flow);
      }
      case "array": return this.arrayEnv(n, c2, flow);
      case "thebibliography": return this.bibliography(n, c2, flow);
      case "picture": return this.picture(n, c2, flow);
      case "titlepage": case "document": case "itshape": case "bfseries": case "small": case "footnotesize": case "large": case "scope": {
        if (env === "itshape") c2.st.i = true; if (env === "bfseries") c2.st.b = true; if (Object.hasOwn(SIZES, env)) c2.st.size = SIZES[env];
        const b = flow.open("div", ' class="env-' + esc(env) + '"'); this.walk(n.kids, c2, flow); flow.close(b); return;
      }
      case "tikzpicture": {
        // (TikZ's drawing: tikz.mjs: paths, styles, transforms, \foreach; what it doesn't draw, a placeholder
        //  naming it, and check's problem says it)
        const src = this.tikzStr(n.kids);
        // (its references count as they are drawn; those of a picture that isn't, as written)
        if (!figures) { this.tikzCount(src); this.needFigures = true; flow.block('<div class="placeholder">[tikzpicture]</div>'); return; }
        try { flow.html(this.drawTikz(src, { styles: this.tikzStyles || "", loads: this.loads, label: (t, f) => this.tikzLabel(t, f, this.macros, this.macroSig, this.stats, (x) => this.tikzRefs(x)) }, this), c2.st); }
        catch (e) {
          if (!isTikzError(e)) throw e;
          if (e.katex && !mathfix) this.needMath = true;
          const why = e.why.replace(/\{\ue001[^{}]*\}?/g, "{...}");
          this.problem("not-rendered", "tikzpicture (" + why + ")");
          flow.block('<div class="placeholder">[tikzpicture: ' + esc(why) + "]</div>");
          this.tikzCount(src);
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
        if (n.box) return this.boxEnv(n, c2, flow);
        if (n.user) { this.walk(n.kids, c2, flow); return; }
        if (n.algorithm && algorithms?.environment(this, n, c2, flow, noHt)) return;
        // (another environment from a package the preview doesn't draw: circuitikz, forest, xy)
        if (Object.hasOwn(ENV_PACKAGE, env)) { flow.block(this.envPlaceholder(env, true)); return; }
        if (!Object.hasOwn(SIZES, env)) { this.unknown.set("env:" + env, (this.unknown.get("env:" + env) || 0) + 1); this.problem("environment", env); }
        else c2.st.size = SIZES[env];
        { const b = flow.open("div", ' class="env-unknown" title="' + esc(env) + '"'); this.walk(n.kids, c2, flow); flow.close(b); }
    }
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
  // (a tagged row's labels made since `had` (how many there were), those of the display's own target, not a footnote's in
  //  it: their text is the \tag's, its argument in the row's source made, kept as TeX for the reference to typeset as the
  //  tag is (math, \&, \textbf, its spaces), and they are equations' (\autoref, \cref), even in a starred display; the
  //  target goes back to `before`, so a \label after the display is the section's, as LaTeX's group gives. An unbraced one
  //  (\tag Z) is its one token where amsmath reads the rows first (one: align, gather, multline); elsewhere the label isn't made)
  tagLabels(src, had, id, before, one) {
    const m = /(?<!\\)(?:\\\\)*\\tag(?![A-Za-z@])\s*\*?\s*(?:(\{)|(\\[A-Za-z]+|\\.|[^\s\\{}]))/.exec(src), T = this.target;
    if (m) {
      let tex = m[2] ?? "";
      if (m[1]) {
        let d = 1, k = m.index + m[0].length;
        for (; k < src.length && d; k++) { if (src[k] === "\\") k++; else if (src[k] === "{") d++; else if (src[k] === "}") d--; }
        tex = src.slice(m.index + m[0].length, k - 1);
      }
      for (const key of this.labelKeys.slice(had)) {
        const L = this.labels.get(key);
        if (!L || L.id !== T.id || L.kind !== T.kind || L.text !== T.text) continue;
        if (m[1] || one) this.labels.set(key, Object.assign({}, L, { text: tex, tex, id, kind: "equation", ckind: "equation" })); else this.labels.delete(key);
      }
    }
    // (the display's link and type stay, as after a numbered one: groupTarget)
    this.target = Object.assign({}, before, { id, kind: "equation", ckind: before.ckind ?? before.kind });
  }
  // (a row's labels, before its \tag's text goes in them. A row of amsmath's with neither number nor \tag (align*,
  //  multline*, \notag) doesn't define its \label: the next row with one takes it, in this display or a later one,
  //  unless that row has its own or an equation comes first, and then it is never defined, "??". gather's is the
  //  section's. A \label after the display is what it was before such a row. eqnarray and equation step their counter
  //  before they know, so a \label with \nonumber has the number not shown)
  rowLabels(base, row, num, had, before, start, id) {
    const own = this.labelKeys.slice(had), k = own.length ? null : this.carried;
    if (base === "eqnarray") return;
    this.carried = null;
    if (base === "equation" || base === "displaymath") return;
    if (row.tag || (num && !row.nonum)) { if (k) this.label(k); return; }
    if (base === "gather") {
      // (its text the section's, its link and type the display's)
      this.target = Object.assign({}, before, { text: start.text, id, kind: "equation", ckind: start.ckind ?? start.kind });
      if (k) this.label(k);
      for (const key of own) this.labels.set(key, Object.assign({}, this.labels.get(key), this.target));
    } else { for (const key of own) this.labels.delete(key); this.labelKeys.length = had; this.carried = own[own.length - 1] ?? k; }
    this.target = before;
  }
  // (a row of a display, or a display: its \tag's text read last, a \theequation in it with the number n where one is given)
  rowStr(nodes, row, n) {
    const s = this.mathStr(nodes, row), at = this.ctr.equation; if (!row.text) return s;
    if (n !== undefined) this.ctr.equation = n;
    const t = this.mathStr(row.text, {}); if (n !== undefined) this.ctr.equation = at;
    return s.replace("\ue020", () => t);
  }
  // (amsmath steps the counter at a row's end, so \setcounter{equation}{7} in it changes its number and its labels')
  rowEnd(num, had, id) {
    const now = this.eqNumber();
    if (now !== num) { this.setTarget(now, id, "equation"); for (const k of this.labelKeys.slice(had)) this.labels.set(k, Object.assign({}, this.labels.get(k), this.target)); }
    return now;
  }
  // (a counter's number in a formula, \theequation in a \tag too, as it is there; \theenumi, told by its space: the item's
  //  label, where that is plain text; null: not known)
  mathCtr(f, a) {
    const c = a.trim(), n = this.ctrVal(c), L = c !== a && this.enumOf(c), t = L?.ref && this.theOf(L);
    if (t) return /</.test(t) ? null : "\\text{" + htmlPlain(t).replace(/[\\{}$&#^_%~]/g, (x) => (x === "\\" ? "\\textbackslash " : x === "~" ? "\\textasciitilde " : x === "^" ? "\\textasciicircum " : "\\" + x)) + "}";
    return n === undefined ? null : n <= 0 && f !== "arabic" ? "" : labelFill("\\" + f + "*", n);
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
      const id = this.nid("eq");
      let num = null;
      const before = this.target, had = this.labelKeys.length;
      // (when the counter is stepped: equation's before the formula, its number read after it; multline's after it, or, with
      //  the numbers on the left, before it, unless it has a \tag or \notag)
      const first = this.ctr.equation, multi = base === "multline", left = multi && this.leqno, row = { own: numbered && !multi };
      const has = (l) => l.some((x) => /^(tag|notag|nonumber)$/.test(this.csName(x) ?? "") || (x.kids && has(x.kids)));
      if (numbered) { num = multi && (!left || has(n.kids)) ? this.eqNext() : this.eqNumber(); this.setTarget(num, id, "equation"); }
      let src = this.rowStr(n.kids, row, multi && this.leqno ? first : undefined);
      if (row.nonum || row.tag) num = null; else if (num !== null && !left) num = multi ? this.rowEnd(num, had, id) : this.eqText();
      this.rowLabels(base, row, num, had, before, before, id);
      // (a \tag{..}'s text is its labels', as amsmath's \eqref prints it; read from the source made, after it, so the
      //  display's own citations keep their order; and the label target after the display is the one before it)
      if (row.tag) this.tagLabels(src, had, id, before, multi);
      if (multi) src = "\\begin{gathered}" + src + "\\end{gathered}";
      flow.par();
      flow.block('<div class="dmath" id="' + id + '">' + this.math(src + (num ? "\\tag{" + num + "}" : ""), true) + "</div>");
      flow.noindent = true; flow.afterDisplay = true;
      return;
    }
    // multi-row: split at top-level \\ ; each numbered row gets \tag
    const rows = [[]];
    for (const k of n.kids) { if (this.csName(k) === "\\") rows.push([]); else rows[rows.length - 1].push(k); }
    const id = this.nid("eq");
    // (eqnarray steps its counter first and after each row, a row without a number's step undone, and back at its end;
    //  eqnarray* only first)
    const parts = [], start = this.target, er = base === "eqnarray"; if (er) this.stepCtr("equation");
    for (const r of rows) {
      let num = null;
      // (a row with nothing in it, after a \\ before \end{align}, is numbered too)
      const empty = rows.length < 2 && r.every((x) => this.isSp(x)), row = { live: er && !empty && id };
      const before = this.target, had = this.labelKeys.length;
      if ((numbered || er) && !empty) { num = er ? this.eqText() : this.eqNext(); this.setTarget(num, id, "equation"); }
      this.rowHad = had; let src = this.rowStr(r, row); this.rowHad = undefined;
      if (num !== null) {
        const no = row.nonum || row.tag || !numbered;
        num = no ? null : er ? this.eqText() : this.rowEnd(num, had, id);
        if (er && numbered) { if (no) this.ctr.equation--; this.stepCtr("equation"); }
      }
      if (!empty) this.rowLabels(base, row, num, had, before, start, id);
      if (row.tag) this.tagLabels(src, had, id, before, true);
      if (er) src = src.replace(/&/, "&").replace(/&([^&]*)&/, "&$1");
      parts.push(src + (num ? "\\tag{" + num + "}" : ""));
    }
    // (no link target of eqnarray*'s: \autoref to a \label after it is what it was before)
    if (er) { this.ctr.equation--; if (!numbered) this.target = start; }
    const envName = base === "gather" ? "gather*" : base === "alignat" ? "align*" : base === "flalign" ? "align*" : "align*";
    let body = parts.join("\\\\");
    if (base === "alignat") body = body.replace(/^\s*\{[^}]*\}/, "");
    flow.par();
    flow.block('<div class="dmath" id="' + id + '">' + this.math("\\begin{" + envName + "}" + body + "\\end{" + envName + "}", true) + "</div>");
    flow.noindent = true; flow.afterDisplay = true;
  }
  isList(env) { return LIST_ENVS.has(env) || !!this.newLists?.has(env); }
  // (amsmath's subequations: one number stepped, a \label's before any equation, kept as \theparentequation while the
  //  equations in it count from 1; the count then goes on from that number)
  subequations(n, ctx, flow) {
    const id = this.nid("eq"), num = this.eqNumber(), old = this.fmt.theparentequation ?? null;
    const setParent = (v) => { this.fmt = Object.assign({}, this.fmt, { theparentequation: v }); };
    this.setTarget(num, id, "equation"); setParent(num);
    this.ctr.parentequation = this.ctr.equation; this.ctr.equation = 0;
    const b = flow.open("div", ' id="' + id + '"');
    try { this.walk(n.kids, ctx, flow); } finally { flow.close(b); this.ctr.equation = this.ctr.parentequation; setParent(old); }
  }
  list(n, ctx, flow) {
    // (a \newlist's: of its type, its counters and depth its own, fam)
    const env = n.env, e0 = this.listSt, type = this.newLists?.get(env) ?? env;
    const kind = type === "description" ? "desc" : /enum/.test(type) ? "enum" : "item", fam = type === env ? kind : env;
    const depth = this.lists.filter((x) => x.fam === fam).length + 1;
    const L = { kind, fam, env, depth, n: 0, li: null }, cn = fam + roman(depth);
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
    // (enumitem's options, or the enumerate package's label: read by engine/lists.mjs (listOpts), not shown; the items'
    //  first number, L.label and L.ref, what \ref names an item by, theirs; a beamer template, [(a)], is beamer.mjs's unless enumitem is loaded)
    if (kind === "enum" && this.cls === "beamer" && this.enumOpt && !this.loaded("pkg", "enumitem")) lead = this.enumOpt(lead, L);
    if (dflt === null && !L.mini) {
      const [o, oj] = this.opt(lead, -1), s = o && !this.isChar(o[0], 60) ? this.str(o) : null;
      if (!lists) this.needLists ||= s !== null; else if (this.listOpts(L, s)) lead = lead.slice(oj + 1);
    }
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
        L.n = step(L.n); this.resets(cn);
        const fams = this.lists.filter((x) => x.fam === fam), nums = fams.map((x) => x.n);
        const d = depth;
        lbl = d === 1 ? nums[0] + "." : d === 2 ? "(" + alph(nums[1]) + ")" : d === 3 ? roman(nums[2]) + "." : Alph(nums[3]) + ".";
        lbl = this.cls === "beamer" && this.enumLabel ? this.enumLabel(ctx) : esc(lbl);
        if (L.label) { lbl = this.labelHtml(L.label(), false); }
        // (the document's own \labelenumi or \theenumi, in force here: filled in; else LaTeX's)
        else {
          const r = this.cls !== "beamer" && ["i", "ii", "iii", "iv"][d - 1];   // (beamer's come from its templates)
          if (r && (Object.hasOwn(this.fmt, "labelenum" + r) || Object.hasOwn(this.fmt, "theenum" + r))) { const s = this.evalFmt("labelenum" + r, this.enumVals(), true); if (s !== null) lbl = this.labelHtml(s, false); }
        }
        // (what \ref gives, as LaTeX composes it, \p@enumN\theenumN: each level's \theenum is enumitem's ref= or
        //  label= filled in, else LaTeX's own (1, a, i, A); the prefix is LaTeX's, from the levels above: none, then
        //  \theenumi, then \theenumi(\theenumii), then that and \theenumiii. So T1) above a default list's (a) above i
        //  gives T1)(a)i, and T1) above Sa) above i gives T1)(Sa))i, as pdflatex with enumitem does)
        this.setTarget(this.itemText(L), "", "item"); if (L.mini && !L.mini.f) this.target.none = true;   // (beamer's [X]: no number, and none for \ref)
      } else if (kind === "item") lbl = L.label ? this.labelHtml(L.label(), false) : this.itemLabel(Math.min(depth, 4) - 1);
      else lbl = "";
      const id = this.nid("it"); if (kind === "enum" && !o) this.target.id = id;
      L.li = flow.open("li", ' id="' + id + '"' + (spec ? ' class="ov" data-ov="' + esc(spec) + '" data-ovm="uncover"' : ""), kind === "desc" ? (lbl ? '<span class="dlabel">' + lbl + "</span> " : "") : '<span class="lbl">' + lbl + "</span>");
      const next = walkUntilItem(j + 1);
      // (walk1: an item is no group, so a label's target set in it is still there after the next \item)
      this.walk1(kids.slice(j + 1, next), ctx, flow);
      i = next;
    }
    if (L.li) flow.close(L.li);
    flow.close(b);
    // (its counter keeps its value after the list, for \setcounter{sv}{\value{enumi}})
    if (kind === "enum") (this.savedCtr ??= Object.create(null))[cn] = L.n;
    this.lists.pop();
    this.listSt = e0;
    if (lists) this.listEnd(L);
  }
  // (an enumerate's item as \ref names it; one of a list with its own label= or ref= is that alone, as enumitem gives it:
  //  Sa), not T1)Sa))
  itemText(L) {
    const t = this.lists.slice(0, this.lists.indexOf(L) + 1).filter((x) => x.fam === L.fam).map((x) => this.theOf(x)), d = t.length, own = t[d - 1];
    if (L.ref && !L.within) return own;
    if (this.cls === "beamer") return L.n;
    return (d === 1 ? "" : d === 2 ? t[0] : t[0] + "(" + t[1] + ")" + (d >= 4 ? t[2] : "")) + own;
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
      this.stepCtr(n.env); num = this.thmNum(n.env);
    }
    const id = this.nid("thm");
    if (num) this.setTarget(num, id, n.env, true);   // (\newtheorem*'s has no number: a \label in it is the section's)
    return { num, id };
  }
  theorem(n, ctx, flow) {
    const th = this.thms[n.env];
    const { num, id } = this.theoremTarget(n, th);
    let kids = n.kids; let note = "";
    const [o, j] = this.opt(kids, -1); if (o) { note = " (" + this.inline(o, ctx) + ")"; kids = kids.slice(j + 1); }
    const c2 = Object.assign({}, ctx, { st: Object.assign({}, ctx.st, { i: th.style === "plain" ? true : ctx.st.i }) });
    const b = flow.open("div", ' class="thm thm-' + th.style + '" id="' + id + '"');
    flow.html('<span class="thmhead">' + esc(th.title) + (num ? " " + this.numHtml(num) : "") + "</span>" + note + (this.noamsthm || !this.amsthm ? " " : th.style === "remark" ? ". " : '<span class="thmhead">.</span> '), Object.assign({}, c2.st, { i: false }));
    this.walk(kids, c2, flow);
    flow.close(b);
  }
  // (engine/tables.mjs draws it: until that is installed, a placeholder, and the render says it needs it)
  tabular(n, ctx, flow) {
    if (!tables) { this.needTables = true; flow.html('<span class="placeholder">[table]</span>', ctx.st); return; }
    this.tabularHtml(n, ctx, flow);
  }
  arrayEnv(n, ctx, flow) { flow.html(this.math("\\begin{array}" + this.mathStr(n.kids) + "\\end{array}", false), ctx.st); }
  // (the keys the document cites, \cite's through macros included and \nocite's, outside the bibliography itself (its
  //  "In ... \cite{parent}"): what BibTeX reads from the .aux, so a .bib's .bbl is made for these (inputs.ts citesDiffer);
  //  each key once, whatever its case, as BibTeX matches them; at most CITE_KEYS different keys: the first past them is
  //  a problem, said once, and over set, so the .bbl lists every entry, as \nocite{*} (inputs.ts citesWanted), never one
  //  cited past the bound left out)
  cited(n, keys) {
    if (this.inBib || !(keys !== undefined || /cite/i.test(n?.cmd ?? ""))) return;
    // (a \DeclareMathOperator's body: its keys kept with the operator, cited where it is used, mathStr)
    if (this.citeSink) { this.citeSink.push(String(keys ?? n.key)); return; }
    const c = this.cites;
    for (const k of String(keys ?? n.key).split(",").map((x) => x.trim()).filter(Boolean)) {
      const low = k.toLowerCase();
      if (k !== "*" && !c.seen.has(low)) {
        if (c.seen.size >= CITE_KEYS) {
          if (!c.over) { c.over = true; this.problems.push({ kind: "cites", name: k, ...this.where() }); }   // (past the 500 problems too: never silent)
          continue;
        }
        c.seen.set(low, k);
      }
      for (const m of this.citeTo ?? [c.seq]) if (!m.has(low)) m.set(low, k);
    }
  }
  // (the citations of what `fn` renders kept apart, in `to`: a title's field, printed where \maketitle is; a heading's or a
  //  caption's, which \tableofcontents and its like print too)
  citing(to, fn) { const was = this.citeTo; this.citeTo = to; try { return fn(); } finally { this.citeTo = was; } }
  // (where a citation in the title block's `field` goes, or, k 1, in a note of it)
  titleCites(field, k = 0) { const c = [new Map(), new Map()]; (this.cites.tf[field] ??= []).push(c); return [c[k]]; }
  // (the citations in what LaTeX sets and the preview doesn't show: \marginpar's left-hand text)
  citedIn(nodes) { nodes.forEach((n, i) => { if (n.t === "R") this.cited(n); else if (this.csName(n) === "nocite") this.cited(null, this.str(this.arg(nodes, i)[0])); else if (n.kids) this.citedIn(n.kids); }); }
  // (a contents list's entry: level, and its citations, the short title's if there is one, but for REVTeX's sections, always listed by the long one)
  // ([its short title typeset or null, its own])
  listed(list, level, n, ctx) {
    const m = new Map(), was = this.citeTo ?? [this.cites.seq], rev = /^revtex4/.test(this.cls) && SEC_LEVEL[n.cmd] > 0;
    let [sh, kids] = this.citing([m], () => this.shortOf(n, ctx));
    if (rev) { sh = null; m.clear(); }
    const h = this.citing(!rev && n.short != null ? was : [...was, m], () => this.inline(kids, ctx));
    if (!rev && n.short && sh === null) this.citing([m], () => { for (const c of n.short.matchAll(/\\(?:no)?cite[a-z]*\*?\s*(?:\[[^\]]*\]\s*){0,2}\{([^{}]*)\}/gi)) this.cited(null, c[1]); });
    if (m.size) list?.push([level, m]);
    return [sh, h];
  }
  // (tocdepth as the class sets it, unless the document does: LaTeX's lists of figures and tables go by it too)
  tocDepth() { return this.tocdepth ?? tocDepthOf(this.cls); }
  // (the least tocdepth a heading is listed at, or, for no heading, a caption: in the AMS classes and acmart a \paragraph
  //  with the \subsubsections; at any: memoir's captions, llncs's parts and chapters, mnras's and IEEEtran's parts and sections, REVTeX's to \subsubsection, its deeper ones never)
  listLevel(h) { const c = this.cls, a = /^(ams|acmart)/.test(c), l = SEC_LEVEL[h]; return l === undefined ? (c === "memoir" ? -Infinity : a || /^tufte/.test(c) ? 0 : 1) : /^revtex4/.test(c) ? (l < 4 ? -Infinity : Infinity) : l < (/^(mnras|IEEEtran)$/.test(c) ? 2 : c === "llncs" ? 1 : -1) ? -Infinity : a ? Math.min(l, 3) : l; }
  // (such lists' citations go here, those at most `depth` deep: with the title's, before the keys cited after)
  citeHere(list, depth = this.tocDepth()) { const q = this.cites.seq; q.set("\n" + q.size, [list, depth]); }
  // (the keys in the order LaTeX's last run writes them, and where \nocite{*} comes among them, as BibTeX adds the .bib's
  //  other entries there; those only in a title or a list never printed are not cited)
  citeKeys() {
    const c = this.cites, keys = new Map(); let allAt;
    const walk = (m) => { for (const [k, v] of m) if (typeof v !== "string") { for (const [d, x] of v[0]) if (d <= v[1]) walk(x); } else if (k === "*") allAt ??= keys.size; else if (!keys.has(k)) keys.set(k, v); };
    walk(c.seq); if (this.cls !== "amsbook") for (const [m] of c.tf.translator ?? []) walk(m); walk(c.last);
    return { all: allAt !== undefined, keys: [...keys.values()], over: c.over, ...(allAt !== undefined ? { allAt } : {}) };
  }
  bibliography(n, ctx, flow) {
    this.bibSeen = true; this.inBib = true;
    // (under the \setcitestyle in force where it begins, as a citation: resolveRef)
    if (this.natBase) { this.nat = n.ns ? this.natSet(n.ns) : this.natBase; if (n.ns) this.natFor.numbers = this.nat.numbers; }
    const [w, j] = this.arg(n.kids, -1);
    const kids = n.kids.slice(j + 1);
    flow.block('<h2 class="bibhead">' + (this.book ? this.name(n, "bib", "Bibliography") : this.name(n, "ref", "References")) + "</h2>");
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
        if (nat || this.natAll || !own) c++;
        const text = own ? this.str(o) : String(c), lab = ay ? A.short : own ? this.inline(o, ctx) : text;
        this.bib.set(this.str(k).trim(), { lab: ay ? text : lab, id, num: !own ? c : /^\d+$/.test(text) ? +text : Infinity, ay: A });
        if (!ay) widest = Math.max(widest, labelEm(text));
        li = flow.open("li", ' id="' + id + '"', ...(ay ? [] : ['<span class="biblab">' + (nat?.dot ? lab + "." : nat?.up ? "<sup>" + lab + "</sup>" : "[" + lab + "]") + "</span> "]));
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
    if (!figures) { this.needFigures = true; flow.block('<div class="placeholder">[picture]</div>'); return; }
    flow.html(this.pictureHtml(n.kids, ctx), ctx.st);
  }

  ams() { return /^ams(art|book|proc)$/.test(this.cls); }
  authorInfo(nodes, i, ctx, kind) {
    if (this.ams() && this.titleOff() && kind !== "urladdr") return i;
    const [o, j0] = this.opt(nodes, i), [a, j] = this.arg(nodes, j0), addr = kind === "address", no = a.every((x) => this.isSp(x));
    if (no && !addr) return j;
    // (a \\ here is a comma, the space before it gone; a \newline a line's end)
    const [of, h] = this.amsData("info", [o ?? [], a], ctx).map((x) => x.replace(/(?:\s*<br class="c">)+\s*/g, (m) => ",".repeat(m.split("<br").length - 1) + " "));
    if ((h || of.trim() || !(no || addr)) && !(this.cls === "amsbook" && this.titleSeen)) (this.meta.info ??= []).push({ who: this.meta.authN ?? 0, kind, h, of: of.trim() });
    return j;
  }
  // (the author data's or the translators' parts set: fields of amsbook's title, elsewhere text after the document's)
  amsData(f, parts, ctx) {
    const was = this.inKw; let h; this.amsIn = f; this.inKw = true;
    const set = () => { h = parts.map((x) => this.inline(x, ctx)); };
    try { if (this.cls === "amsbook") this.fieldThanks(f, set, true); else this.citing(!this.ams() ? this.citeTo : f === "info" ? [this.cites.last] : this.titleCites(f), set); } finally { this.amsIn = null; this.inKw = was; }
    return h;
  }
  // (the authors' addresses in the order given: at amsart's and amsproc's end, on amsbook's title page; an \address or
  //  another author's starts a paragraph)
  authorInfoHtml(st = "") {
    const LAB = { curraddr: "Current address", email: "Email address", urladdr: "URL" }; let t = "", who = null;
    for (const x of this.meta.info ?? []) {
      t += (!t ? "" : x.kind === "address" || x.who !== who ? '</div><div class="p">' : "<br>") + (x.kind === "address" ? (x.of && "(" + x.of + ") ") + '<span style="font-variant:small-caps">' + x.h + "</span>" : "<i>" + LAB[x.kind] + "</i>" + (x.of && ", " + x.of) + ": " + x.h);
      who = x.who;
    }
    return t && '<div class="amsaddr"' + st + '><div class="p">' + t + "</div></div>";
  }
  andParts(a) { const parts = [[]]; for (const x of a) { if (this.csName(x) === "and") parts.push([]); else parts[parts.length - 1].push(x); } return parts; }
  // ("A, B, and C")
  andList(A) { return A.length > 1 ? A.slice(0, -1).join(", ") + (A.length > 2 ? ", and " : " and ") + A[A.length - 1] : A[0]; }
  amsShort(nodes, i) { return this.ams() ? this.opt(nodes, i) : [null, i]; }
  // (a list's \theenumN for its item now: enumitem's ref= or label= filled in, else LaTeX's own for its depth)
  // (a format filled in, the document's own where it gave one, else LaTeX's (\thesubsection is \thesection.\arabic
  //  {subsection}, \labelenumi \theenumi.): \the<name> replaced, then each \arabic, \alph, \Alph, \roman, \Roman of a
  //  counter with the renderer's own value (a heading's, a figure's, the enclosing items' in vals); null when anything
  //  else is left in it, or a counter this doesn't know, so the caller numbers as LaTeX's default does; tex: a font
  //  command and math may be left in it, for KaTeX)
  // (engine/lists.mjs: until it is there, LaTeX's own numbers)
  evalFmt() { this.needLists = true; return null; }
  // (a heading level's number as the document's format gives it where it has one in the level's chain, else LaTeX's: what
  //  a theorem, an equation or a figure numbered within it is prefixed with)
  numOf(c) {
    if (c === "part") return (this.fmt.thepart == null ? null : this.evalFmt("thepart")) ?? (ARABIC_PART.test(this.cls) ? String(this.ctr.part) : roman(this.ctr.part).toUpperCase());
    const lv = SEC_NAMES.indexOf(c);
    if (lv < 0) return this.secNum(1);
    if (SEC_NAMES.slice(this.book ? 0 : 1, lv + 1).some((x) => Object.hasOwn(this.fmt, "the" + x))) { const f = this.evalFmt("the" + c); if (f !== null) return f; }
    return c === "chapter" ? this.chapNum() : this.secNum(lv);
  }
  // (the enclosing enumerate items' numbers, by counter: enumi, enumii, ...)
  enums() { return this.lists.filter((x) => x.fam === "enum"); }
  enumVals() { const v = {}; this.enums().forEach((x, k) => { if (k < 4) v["enum" + ["i", "ii", "iii", "iv"][k]] = x.n; }); return v; }
  theOf(X) {
    const r = ["i", "ii", "iii", "iv"][X.depth - 1];
    if (!X.ref && r && Object.hasOwn(this.fmt, "theenum" + r)) { const s = this.evalFmt("theenum" + r, this.enumVals()); if (s !== null) return s; }
    return this.theOf0(X);
  }
  theOf0(X) { return X.ref ? this.labelHtml(X.ref(), true) : X.depth === 1 ? String(X.n) : X.depth === 2 ? alph(X.n) : X.depth === 3 ? roman(X.n) : Alph(X.n); }
  // (a list label from enumitem's template, its number put in: the shape switches \textup, \upshape, \normalfont and the
  //  like dropped, \textbf and \textit or \emph kept, the rest as a citation's note is typeset; plain: the text alone)
  // (the enclosing enumerate whose counter is enumi, enumii, enumiii or enumiv, if one is open)
  enumOf(name) { const d = { enumi: 1, enumii: 2, enumiii: 3, enumiv: 4 }[name]; return d ? this.enums()[d - 1] : this.newOf?.(name); }
  // (an itemize level's mark, 0 to 3: the document's own \labelitemi, in force here, one naming another level's too; else
  //  LaTeX's. One with a command that isn't drawn: LaTeX's, and said)
  itemLabel(d) {
    const std = (this.itemLbls ?? ["•", "–", "∗", "·"])[d], t = this.fmt["labelitem" + ["i", "ii", "iii", "iv"][d]];
    return typeof t === "string" ? this.ownMark(t, d) ?? std : std;
  }
  ownMark() { this.needLists = true; return null; }   // (engine/lists.mjs's)
  labelHtml(t, plain) {
    t = t.replace(/\\(?:upshape|normalfont|rmfamily|mdseries|itshape|bfseries|scshape|small|footnotesize|bf|it|rm|sc|em)(?![A-Za-z]) */g, "").replace(/\\(?:textup|textnormal|textrm|textmd) *\{([^{}]*)\}/g, "$1");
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
    const parts = String(s).split(/(\$[^$]*\$|\\(?:eq)?ref *\{[^{}]*\})/), tex = plain === "tex";
    for (const p of parts) {
      const ref = /^\\((?:eq)?ref) *\{(.*)\}$/s.exec(p);
      if (ref) { const r = { t: "R", cmd: ref[1], key: ref[2] }; out += tex ? this.mathRef(r) : this.resolveRef(r, plain); continue; }
      // (in math: its own TeX, between TAG_TEX marks, for KaTeX to typeset in place)
      if (tex && /^\$[^$]*\$$/.test(p)) { out += TAG_MARK + p + TAG_MARK; continue; }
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
  //  reference from the first run's labels and bibliography (render, below). A title's placeholders also need
  //  the list of references from the run that made the title.)
  refTex(n) { return this.mathRef(n).split(TAG_TEX).map((x, k) => (k % 2 ? x : texText(x))).join(""); }
  mathRef(n) {
    // (a label of the row being read: its number isn't known before the row's end, \notag or \tag)
    const inRow = this.rowHad !== undefined && this.labelKeys.indexOf(String(n.key), this.rowHad) >= 0;
    if (n.cmd === "nameref" && refNames) {
      const title = this.labels.get(n.key)?.name;
      if (title === undefined || title.includes("\u0001R")) {
        if (!this.prior?.refs) { (this.mathAhead ??= []).push(n); return "??"; }
        const now = [this.labels, this.bib, this.refs];
        [this.labels, this.bib, this.refs] = [this.prior.labels, this.prior.bib, this.prior.refs];
        try { return this.resolveRef(n, "tex"); } finally { [this.labels, this.bib, this.refs] = now; }
      }
    }
    if (n.cmd !== "nameref" && (inRow || !this.refKnown(n))) {
      if (this.prior) {
        const now = [this.labels, this.bib];
        [this.labels, this.bib] = [this.prior.labels, this.prior.bib];
        let s; try { s = this.resolveRef(n, "tex"); } finally { [this.labels, this.bib] = now; }
        this.fromPrior?.push([n, this.nat, s]); return s;
      }
      (this.mathAhead ??= []).push(n);
    }
    return this.resolveRef(n, "tex");
  }
  // (its keys: a citation's and \cref's a list, a \ref's one key, commas and all (\eqref{eq:x,y}))
  refKeys(n) {
    const cite = CITE_CMDS.has(n.cmd);
    const ks = cite || n.cmd === "cref" || n.cmd === "Cref" ? String(n.key).split(",").map((k) => k.trim()).filter(Boolean) : [String(n.key)];
    return ks.map((k) => (cite ? this.bib.has(k) : this.labels.has(k)));
  }
  refKnown(n) { return this.refKeys(n).every(Boolean); }
  resolveRef(r, plain) {
    // (a starred reference, \ref*{key}: the same text, without its link)
    if (r.star && !plain) return this.resolveRef(Object.assign({}, r, { star: false }), false).replace(/<a\b[^>]*>|<\/a>/g, "");
    // (under the \setcitestyle, \bibpunct or \citestyle in force where it is)
    if (this.natBase && CITE_CMDS.has(r.cmd)) { const was = this.nat, own = r.ns ? this.natSet(r.ns) : this.natBase; if (own !== was) { this.nat = own; try { return this.resolveRef(r, plain); } finally { this.nat = was; } } }
    if (NAT_ALT.has(r.cmd) && this.nat) return this.natAlt(r, plain);
    const cite = CITE_CMDS.has(r.cmd);
    if (cite && this.nat) return this.nat.ay ? this.ayCite(r, plain) : this.natCite(r, plain);
    // (natbib's own not loaded, or not to be had: a number isn't an author or a year, so theirs is "?")
    if (cite) {
      const parts = r.key.split(",").map((k) => k.trim()).filter(Boolean).map((k) => { const b = this.bib.get(k); return b && !/^cite(author|year)/.test(r.cmd) ? (plain ? b.lab : '<a href="#' + b.id + '">' + b.lab + "</a>") : this.citeMiss(k, plain); });
      return "[" + this.preNote(r, plain) + parts.join(", ") + (r.opt ? ", " + this.noteHtml(r.opt, plain) : "") + "]";
    }
    if (/^([cC]ref|nameref)$/.test(r.cmd) && !refNames) { this.needRefNames = true; return ""; }
    if (r.cmd === "cref" || r.cmd === "Cref") return this.cref(r, plain);
    const L = this.labels.get(r.key);
    if (r.cmd === "hyperref") return plain || !L?.id ? "" : r.end ? "</a>" : '<a class="ref" href="#' + L.id + '">';
    if (!L) { const [a, b] = r.cmd === "eqref" ? "()" : ["", ""]; return plain ? a + "??" + b : a + '<span class="missing" title="' + esc(r.key) + '">??</span>' + b; }
    if (r.cmd === "nameref") return this.nameRef(r, plain, L);
    // (an equation's \tag, or a number with TeX in it: typeset, and an empty one is empty, as LaTeX prints it)
    if (L.tex !== undefined && r.cmd !== "pageref") {
      const t = this.tagRef(L, plain), body = r.cmd === "eqref" ? "(" + t + ")" : r.cmd === "autoref" ? (plain ? unesc(this.autoText(L, "\ue006", r).replace(/<[^>]*>/g, "")).replace("\ue006", () => t) : this.autoText(L, t, r)) : t;
      return !plain && L.id ? '<a class="ref" href="#' + L.id + '">' + body + "</a>" : body;
    }
    let txt = L.text;   // (a \label before anything numbered, or an empty number: empty, as LaTeX prints it)
    if (r.cmd === "eqref") txt = "(" + txt + ")";
    if (r.cmd === "pageref") txt = "↑";
    if (r.cmd === "autoref") { const h = this.autoText(L, esc(txt), r); return plain ? unesc(h.replace(/<[^>]*>/g, "")) : L.id ? '<a class="ref" href="#' + L.id + '">' + h + "</a>" : h; }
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
  // Inside a link, strip other links after resolving deferred references and citations.
  linkText(h) {
    return h.replace(/\u0001R(\d+)\u0002/g, (_, k) => this.resolveRef(this.refs[+k], false)).replace(/<a\b[^>]*>|<\/a>/g, "");
  }
  // (depth: tocdepth; past it nothing under the heading)
  linesHtml(name, lines, depth = 9) {
    if (!lines?.length) return "";
    return '<div class="toc"><h2>' + name + "</h2>" + lines.filter((t) => t.level <= depth).map((t) => '<div class="toc' + Math.min(3, t.level) + '"><a' + (t.id ? ' href="#' + t.id + '"' : "") + ">" + (t.num ? '<span class="tocnum">' + esc(t.num) + "</span>" : "") + this.linkText(t.title) + "</a></div>").join("") + "</div>";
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
    const A = m.authors ?? [], au = /^ams(art|proc)$/.test(this.cls) && A.length > 1 ? this.andList(A) : m.author;
    return '<div class="titleblock">' + (m.title ? '<div class="title">' + m.title + "</div>" : "") + (m.subtitle ? '<div class="subtitle">' + m.subtitle + "</div>" : "") + (this.titleRule?.() ?? "") + (au ? '<div class="author">' + au + "</div>" : "") + (m.institute ? '<div class="institute">' + m.institute + "</div>" : "") + (ams && this.cls === "amsbook" ? this.authorInfoHtml(' style="text-align:left"') : "") + (ams && m.dedicatory ? '<div class="dedicatory"><i>' + m.dedicatory + "</i></div>" : "") + (date ? '<div class="date">' + date + "</div>" : "") +
      (bm ? this.titleNotes(m) : "") + "</div>" + (this.absInTitle || "");
  }
  // (the title's notes, as LaTeX sets them at the foot of the first page, before its footnotes: \thanks's, marked by
  //  the footnote symbols; in the AMS classes the date, the subject classes and the key words first, and \thanks's
  //  unmarked)
  titleNotes(m) {
    const art = /^ams(art|proc)$/.test(this.cls), ams = this.ams();
    if (ams && this.titling()) m = { ...m, subjclass: null, keywords: null, from: m.to, tf: { title: m.tf.title, date: m.tf.date } };
    // (a note closed by a period unless it ends in punctuation: every one in amsart and amsproc, only \thanks's in amsbook)
    const dot = (h) => (/[.,;:?!]$/.test(h.replace(/<[^>]*>/g, "").trim()) ? h : h + "."), end = (h) => (art ? dot(h) : h);
    const notes = (this.cls === "amsart" && m.date && !this.titling() ? "<div><i>Date</i>: " + end(m.date) + "</div>" : "") +
      (m.subjclass ? "<div><i>" + m.subjclass.year + " Mathematics Subject Classification.</i> " + end(m.subjclass.h) + "</div>" : "") + (m.keywords ? "<div><i>Key words and phrases.</i> " + end(m.keywords) + "</div>" : "") + (ams && !art && m.tr && !this.titling() ? "<div>Translated by: " + this.andList(m.tr) + "</div>" : "") +
      this.thanksOrder(m).map(([k, n]) => !m.thanks[k] ? "" : "<div>" + (ams || !n ? "" : this.noteSym(n, m) + " ") + (ams ? dot(m.thanks[k]) : m.thanks[k]) + "</div>").join("");
    return notes ? '<div class="thanks">' + notes + "</div>" : "";
  }
  // (a \thanks's mark: a symbol, or on a title page of its own (not KOMA's), in beamer and in tufte's the
  //  document's \thefootnote, as it is at the title, its counters too)
  noteSym(n, m) {
    if ((!this.titlePage() || this.koma) && !NUM_NOTES.test(this.cls)) return fnsym(n);
    const { fmt, ctr, appendix } = this; if (m?.ctr) ({ fmt: this.fmt, ctr: this.ctr, appendix: this.appendix } = m); const k = this.noteMark(n, false)[0]; Object.assign(this, { fmt, ctr, appendix }); return k;
  }
  thanksMark(k, m) { if (k < 0) return this.noteSym(-1 - k, m); for (const [j, n] of this.thanksOrder(m)) if (j === k) return this.noteSym(n, m); return ""; }



  run(events, I) {
    this.I = I;
    this.sageItems = []; this.sageStates = (this.opts.sage && Array.isArray(this.opts.sage.states)) ? this.opts.sage.states : [];
    this.sageShown = new Set(); this.mathFails = []; this.mathStale = false; Z?.on();
    const nodes = this.nodes = buildTree(events, this.sageItems);
    if (events.some((e) => e.k === "internals")) this.needInternals = true;
    if (events.some((e) => e.k === "cls" && e.cls === "exam")) {
      if (exam) this.exam = exam(this, nodes);
      else this.needExam = true;
    }
    // (saved results, `sagebrush latex run`'s file: item n's counts while it and every item before it are the code that
    //  was run, the code running in order in one session; sagetex.mjs savedStates)
    if (this.opts.sage && Array.isArray(this.opts.sage.saved)) this.sageStates = show.savedStates(this.sageItems, this.opts.sage.saved);
    // preamble: definitions and metadata only (its text output is discarded)
    const di = nodes.findIndex((x) => x.t === "doc");
    const pre = di >= 0 ? nodes.slice(0, di) : [];
    const body = di >= 0 ? nodes.slice(di + 1) : nodes;
    const ctx = { st: { al: "" } };
    this.envEnds(pre, true); this.inPreamble = true; this.walk(pre, ctx, new Flow(false)); this.inPreamble = false;
    this.envEnds(body);
    // (KaTeX's cache is keyed by the macros' text, hashed: two 32-bit hashes and the length, so a macro whose body
    //  changes and keeps its length (a math \cite's [?] becoming [1]) isn't taken for the old one)
    this.macroSig = macroHash(Object.entries(this.macros).map(([k, v]) => k + "=" + v).join(";"));
    const flow = new Flow(false);
    // (the body's context: a fresh style, and what the preamble set that lasts (beamer's colours, engine/beamer.mjs, and the document's lengths))
    // (a page break in the body ends its page: the title's notes and the footnotes set so far go there, as LaTeX sets them
    //  at the page's foot)
    // (inside a minipage, a break leaves the page's footnotes where they are: they are the page's, not the minipage's)
    flow.onBreak = (f) => { if (!this.inMini) this.flushFootnotes(f); };
    this.walk(body, { st: { al: "" }, bcol: ctx.bcol, btpl: ctx.btpl, lens: ctx.lens, exam: ctx.exam }, flow);
    // (amsart's and amsproc's translators and author addresses: at the article's end, before the first page's notes and footnotes)
    if (this.ams() && this.cls !== "amsbook") { const { tr, info } = this.meta; if (tr) flow.block('<div class="p" style="text-align:right">Translated by ' + this.andList(tr) + "</div>"); if (info) flow.block(this.authorInfoHtml()); }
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
      for (const f of FIELDS) if (m[f] || m[f] === null) for (const k of m.sage[f] ?? []) this.sageShown.add(k);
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
    const marks = (h, f) => h.replace(/\ufdd0(-?\d+)\ufdd0/g, (_, k) => f(+k)), title = (m) => (titles.includes(m) ? marks(this.titleHtml(m), (k) => this.thanksMark(k, m)) : "");
    // (a \ref to a title's note: its mark in the last title that prints it, as the .aux's last \newlabel counts)
    const mark = new Map(); for (const m of this.titles.length ? this.titles : [this.meta]) for (const [k, n] of this.thanksOrder(m)) mark.set(k, this.noteSym(n, m));
    // eslint-disable-next-line no-control-regex
    chunks = chunks.map((c) => marks(c.replace(/\u0001A(\d+)\u0002/g, (_, k) => (titled ? "" : this.abstracts[+k])).replace(/\u0001TOC(\d+)\u0002/g, (_, k) => this.linesHtml(this.tocNames[k][0], this.toc, this.tocNames[k][1])).replace(/\u0001LO(figure|table)(\d+)\u0002/g, (_, c, k) => this.linesHtml(this.tocNames[k][0], this.floatLines?.[c])).replace(/\u0001TITLE(\d+)\u0002/g, (_, k) => title(this.titles[+k])).replace(/\u0001TN(\d+)\u0002/g, (_, k) => (titled ? this.titleNotes(this.titles[+k]) : "")).replace(/\u0001R(\d+)\u0002/g, (_, k) => this.resolveRef(this.refs[+k], false)), (k) => mark.get(k) ?? (k < 0 ? this.noteSym(-1 - k, this.titles[this.titles.length - 1]) : ""))
      // (beamer's headline (h), footline (f) or sidebar (s) of frame k: engine/beamer.mjs, once every section is known)
      .replace(/\u0001B([hfsp])(\d+)\u0002/g, (_, w, k) => this.furnish(w, +k)).replace(/\u0001RC\u0002/g, () => (this.ruleCol ? this.ruleCol() : "")));
    // (last: a citation shows a natbib label's items, natbib.mjs; none is left out)
    const hidden = this.sageItems.filter((it, k) => !this.sageShown.has(k));
    for (const it of hidden) if (!it.err) it.err = "hidden";
    if (hidden.length) this.chunkPos.unshift(-1);
    if (hidden.length) chunks.unshift('<div class="sagestate"><span class="sagechip s-error">' + esc(hidden.length + (hidden.some(isNonSage) ? " code item" : " Sage code item") + (hidden.length === 1 ? "" : "s") + " can't be run: " + show.whyRejected({ err: "hidden" })) + "</span></div>");
    return chunks;
  }
}

// ------------------------------------------------------------------ commands
const st1 = (fn) => function (nodes, i, ctx, flow) {   // a style command with one argument
  const [a, j] = this.arg(nodes, i);
  const c2 = Object.assign({}, ctx, { st: Object.assign({}, ctx.st) }); fn(c2.st);
  this.group(a, c2, flow); return j;
};
const decl = (fn) => function (nodes, i, ctx) { fn(ctx.st); return i; };
const box = (render) => function (nodes, i, ctx, flow) { return render.call(this, nodes, i, ctx, flow); };
const setTo = function (nodes, i, ctx) { const [a, j] = this.arg(nodes, i), [, j2] = this.arg(nodes, j); this.setLen(ctx, this.str(a).trim(), { bad: this.csName(nodes[i]) ?? "settowidth" }); return j2; };
const arith = function (nodes, i, ctx) {
  let k = i + 1; while (this.isSp(nodes[k])) k++;
  const nm = this.csName(nodes[k]);
  return !nm ? i : LENGTHS.has(nm) || this.lenNames.has("\\" + nm) ? this.lengthAssign(nodes, k, ctx, this.csName(nodes[i])) : k;
};
const newLen = function (nodes, i) { const [a, j] = this.arg(nodes, i); this.lenNames.set(this.str(a).trim(), this.csName(nodes[i]) !== "newdimen"); return j; };   // (whether it is glue)
const CMDS = {
  // (the page's number again unknown: from 1, in another style)
  pagenumbering(nodes, i) { delete this.ctr.page; return i; },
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
  "\\": function (nodes, i, ctx, flow) { if (this.amsIn === "info") { flow.html('<br class="c">', ctx.st); return i; } let [, j] = this.star(nodes, i); const [o, j2] = this.opt(nodes, j); flow.html("<br>" + (o ? '<span class="vsp" style="height:' + (this.dim(o, ctx, true) || "0") + '"></span>' : ""), ctx.st); return o ? j2 : j; },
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
    const parts = this.andParts(a);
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
  // (the AMS classes' own: a line under the authors, its notes printed by amsbook only (in the others a \footnote cites where it stands, a \thanks doesn't), and the translators (amsbook's with the title's notes, else at the end))
  dedicatory: function (nodes, i, ctx, flow) { if (!this.ams()) { this.unk("dedicatory", flow, ctx.st); return i; } if (this.titleOff()) return i; const [a, j] = this.arg(nodes, i); this.inKw = true; this.field("dedicatory", a, ctx); this.inKw = false; if (this.cls !== "amsbook") delete this.meta.tf.dedicatory; return j; },
  translator: function (nodes, i, ctx, flow) {
    if (!this.ams()) { this.unk("translator", flow, ctx.st); return i; }
    const [a, j] = this.arg(nodes, i), h = this.amsData("translator", this.andParts(a), ctx).filter((x) => x);
    if (h.length && !(this.cls === "amsbook" && this.titleSeen)) (this.meta.tr ??= []).push(...h); return j;
  },
  // (the AMS classes' author data (authorInfoHtml); \keywords and \subjclass, the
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
    // (amsbook's \footnotes in the title's fields are at the foot of the title page, not of the page before it)
    const own = this.fnotes.filter((x) => x.tf); this.fnotes = this.fnotes.filter((x) => !x.tf);
    if (tp || again) { flow.pageBreak(); this.col = 1; }
    this.titleSeen = true; this.titleMark(flow, base); this.fnotes.unshift(...own);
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
  // (a counter's number as an \edef found it: demo-machine.mjs snapshot)
  "sb@snap": function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.text(this.snaps?.get(this.str(a).trim()) ?? "", ctx.st); return j; },
  tableofcontents: function (nodes, i, ctx, flow) { this.citeHere(this.cites.toc); flow.block("\u0001TOC" + ((this.tocNames ??= []).push([this.name(nodes[i], "contents", "Contents"), this.tocDepth()]) - 1) + "\u0002"); return i; },
  ...Object.fromEntries(["figure", "table"].map((k) => ["listof" + k + "s", function (nodes, i, ctx, flow) { this.citeHere(this.cites[k]); flow.block("\u0001LO" + k + ((this.tocNames ??= []).push([this.name(nodes[i], "list" + k, k === "table" ? "List of Tables" : "List of Figures")]) - 1) + "\u0002"); return i; }])),
  // (engine/lists.mjs's, asked for)
  ...Object.fromEntries(["captionof", "ContinuedFloat", "addcontentsline"].map((k) => [k, function (nodes, i) { this.needLists = true; return i; }])),
  // (\begingroup ... \endgroup: a group as braces are: what is set in it (the style, \tikzset's, beamer's colours and
  //  templates) is restored at its end)
  begingroup: function (nodes, i, ctx) { (this.semi ??= []).push({ ctx, st: Object.assign({}, ctx.st), bcol: ctx.bcol, btpl: ctx.btpl, lens: ctx.lens, target: this.target, ts: this.tikzStyles, tb: this.tikzBytes, fk: this.floatKind }); return i; },
  endgroup: function (nodes, i, ctx) {
    const g = this.semi?.pop();
    if (g) { this.groupTarget(g.target); this.tikzStyles = g.ts; this.tikzBytes = g.tb; this.floatKind = g.fk; }
    if (g && g.ctx === ctx) { for (const k of Object.keys(ctx.st)) delete ctx.st[k]; Object.assign(ctx.st, g.st); ctx.bcol = g.bcol; ctx.btpl = g.btpl; ctx.lens = g.lens; }
    return i;
  },
  bgroup: function (...a) { return CMDS.begingroup.apply(this, a); }, egroup: function (...a) { return CMDS.endgroup.apply(this, a); },
  appendix: function (nodes, i) {
    // (LaTeX's \appendix sets \thesection (\thechapter in a book) to \Alph: the machine marks that format, globally, so a
    //  group's end gives it back, not the one before \appendix)
    this.appendix = true; this.kpre = this.kap ?? this.kpre; if (this.book) this.ctr.chapter = this.ctr.section = 0; else if (this.cls !== "beamer") this.ctr.section = this.ctr.subsection = 0; return i; },
  url: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); const u = this.str(a).replace(/\\([#%&_~$])/g, "$1"); const s = safeUrl(u); flow.html(s ? '<a class="url" href="' + esc(s) + '" target="_blank" rel="noopener noreferrer">' + esc(u) + "</a>" : '<span class="url">' + esc(u) + "</span>", ctx.st); return j; },
  nolinkurl: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="url">' + esc(this.str(a)) + "</span>", ctx.st); return j; },
  // hyperref's \hyperlink{name}{text} (a link to \hypertarget{name}{text}'s text; the kernel's \MakeLinkTarget*{name} a
  // target with no text): their names read before expansion by the machine (demo-machine.mjs), passed as sb@ ones
  "sb@hyperlink": function (nodes, i, ctx, flow) { return CMDS.hyperlink.call(this, nodes, i, ctx, flow); },
  "sb@hypertarget": function (nodes, i, ctx, flow) { return CMDS.hypertarget.call(this, nodes, i, ctx, flow); },
  hyperlink: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); const [b, j2] = this.arg(nodes, j); flow.html('<a class="ref" href="#' + htId(this.str(a)) + '">' + this.inline(b, this.innerCtx(ctx)) + "</a>", ctx.st); return j2; },
  hypertarget: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); const [b, j2] = this.arg(nodes, j); flow.html(this.htTarget(this.str(a)) + this.inline(b, this.innerCtx(ctx)), ctx.st); return j2; },
  href: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); const [b, j2] = this.arg(nodes, j); const s = safeUrl(this.str(a).replace(/\\([#%&_~$])/g, "$1")); const inner = this.inline(b, this.innerCtx(ctx)); flow.html(s ? '<a href="' + esc(s) + '" target="_blank" rel="noopener noreferrer">' + inner + "</a>" : inner, ctx.st); return j2; },
  // Defer both ends until the label is known. Keep the text in place so a title can still be copied
  // by \nameref. Inside the link, references keep their text alone, as with \ref*.
  hyperref: function (nodes, i, ctx, flow) {
    const [o, j] = this.opt(nodes, i), [b, j2] = this.arg(nodes, j);
    let h = this.inline(b, this.innerCtx(ctx));
    if (o) {
      const key = this.str(o);
      h = h.replace(/<a\b[^>]*>|<\/a>/g, "").replace(/\u0001R(\d+)\u0002/g, (_, k) =>
        "\u0001R" + (this.refs.push({ ...this.refs[+k], star: true }) - 1) + "\u0002");
      h = this.refPh({ cmd: "hyperref", key }) + h + this.refPh({ cmd: "hyperref", key, end: true });
    }
    flow.html(h, ctx.st); return j2;
  },
  texorpdfstring: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); const [, j2] = this.arg(nodes, j); this.walk(a, ctx, flow); return j2; },
  ensuremath: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html(this.math(this.mathStr(a), false), ctx.st); return j; },
  fbox: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="tex-fbox">' + this.inline(a, this.inBox(ctx)) + "</span>", ctx.st); return j; },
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
    [o, j] = this.opt(nodes, j); if (o) h = this.dim(o, ctx);
    [o, j] = this.opt(nodes, j); if (o) ipos = this.str(o).trim()[0] || null;
    const [w, j2] = this.arg(nodes, j); const [a, j3] = this.arg(nodes, j2);
    const width = this.dim(w, ctx) || "auto";
    const f = new Flow(false); this.group(a, Object.assign({}, ctx, { boxw: this.boxw(w, ctx), pctw: undefined, st: Object.assign({}, ctx.st, { al: "" }) }), f);
    const inner = f.finish().join("");
    const ip = ipos || pos;
    flow.html('<span class="parbox va-' + esc(pos === "m" ? "c" : pos) + '" style="width:' + width + (h ? ";height:" + h : "") + '"><span class="pbin ip-' + esc(ip === "m" ? "c" : ip) + '">' + inner + "</span></span>", ctx.st);
    return j3;
  },
  raisebox: function (nodes, i, ctx, flow) { const [d, j] = this.arg(nodes, i); let j2 = j, o; [o, j2] = this.opt(nodes, j2); [o, j2] = this.opt(nodes, j2); void o; const [a, j3] = this.arg(nodes, j2); flow.html('<span style="display:inline-block;position:relative;bottom:' + (this.dim(d, ctx, true) || "0") + '">' + this.inline(a, this.inBox(ctx)) + "</span>", ctx.st); return j3; },
  phantom: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="phantom">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; },
  hphantom: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="phantom hph">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; },
  vphantom: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="phantom vph">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; },
  smash: function (nodes, i, ctx, flow) { const [, j0] = this.opt(nodes, i); const [a, j] = this.arg(nodes, j0); flow.html('<span class="smash">' + this.inline(a, this.innerCtx(ctx)) + "</span>", ctx.st); return j; },
  llap: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="tex-llap"><span>' + this.inline(a, this.innerCtx(ctx)) + "</span></span>", ctx.st); return j; },
  rlap: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.html('<span class="tex-rlap"><span>' + this.inline(a, this.innerCtx(ctx)) + "</span></span>", ctx.st); return j; },
  marginpar: function (nodes, i, ctx, flow) { const [o, j0] = this.opt(nodes, i); if (o) this.citedIn(o); const [a, j] = this.arg(nodes, j0); flow.html('<span class="marginpar">' + this.inline(a, Object.assign({}, ctx, { st: { al: "" } })) + "</span>", ctx.st); return j; },
  todo: function (nodes, i, ctx, flow) { const [, j0] = this.opt(nodes, i); const [a, j] = this.arg(nodes, j0); flow.html('<span class="marginpar todo">' + this.inline(a, Object.assign({}, ctx, { st: { al: "" } })) + "</span>", ctx.st); return j; },
  hspace: function (nodes, i, ctx, flow) { const [, j0] = this.star(nodes, i); const [a, j] = this.arg(nodes, j0); const w = this.dim(a, ctx); this.unknownLength(a, w); flow.html('<span class="hsp" style="width:' + (w || "0") + '"></span>', ctx.st); return j; },
  vspace: function (nodes, i, ctx, flow) { const [, j0] = this.star(nodes, i); const [a, j] = this.arg(nodes, j0); const h = this.dim(a, ctx, true); this.unknownLength(a, h); flow.block('<div class="vsp" style="height:' + (h && !h.startsWith("-") ? h : "0") + '"></div>'); return j; },
  vskip: function (nodes, i, ctx, flow) { const [d, j] = this.dimen(nodes, i, ctx, true, true); flow.block('<div class="vsp" style="height:' + (d || "0") + '"></div>'); return j; },
  hskip: function (nodes, i, ctx, flow) { const [d, j] = this.dimen(nodes, i, ctx); flow.html('<span class="hsp" style="width:' + (d || "0") + '"></span>', ctx.st); return j; },
  kern: function (nodes, i, ctx, flow) { const [d, j] = this.dimen(nodes, i, ctx, false); flow.html('<span class="hsp" style="width:' + (d || "0") + '"></span>', ctx.st); return j; },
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
    if (o) { const t0 = this.target; this.group(o, Object.assign({}, ctx, { st: Object.assign({}, ctx.st) }), flow); this.groupTarget(t0); if (!flow.inline) flow.par(); }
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
  rule: function (nodes, i, ctx, flow) {
    const [, j0] = this.opt(nodes, i), [w, j1] = this.arg(nodes, j0), [h, j2] = this.arg(nodes, j1), cw = this.dim(w, ctx), ch = this.dim(h, ctx, true);
    this.unknownLength(w, cw); this.unknownLength(h, ch);
    flow.html('<span class="rule" style="width:' + (cw || "0") + ";height:" + (ch || "0") + '"></span>', ctx.st); return j2;
  },
  symbol: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); const c = this.charCode(this.str(a)); if (c !== null) flow.text(String.fromCodePoint(c), ctx.st); return j; },
  char: function (nodes, i, ctx, flow) { let s = "", j = i + 1; while (j < nodes.length && nodes[j].t === "x" && !isCs(nodes[j].v) && catOf(nodes[j].v) !== CAT.SPACE && /["'`0-9A-Fa-f]/.test(String.fromCodePoint(codeOf(nodes[j].v)))) { s += String.fromCodePoint(codeOf(nodes[j].v)); j++; } if (this.isSp(nodes[j])) j++; const c = this.charCode(s); if (c !== null) flow.text(String.fromCodePoint(c), ctx.st); return j - 1; },
  color: function (nodes, i, ctx) { const [o, j0] = this.opt(nodes, i); const [a, j] = this.arg(nodes, j0); const c = this.colorOf(this.str(a).trim(), o ? this.str(o) : null); if (c) ctx.st.color = c; return j; },
  textcolor: function (nodes, i, ctx, flow) { const [o, j0] = this.opt(nodes, i); const [a, j] = this.arg(nodes, j0); const [b, j2] = this.arg(nodes, j); const c = this.colorOf(this.str(a).trim(), o ? this.str(o) : null); const c2 = Object.assign({}, ctx, { st: Object.assign({}, ctx.st, c ? { color: c } : {}) }); this.group(b, c2, flow); return j2; },
  colorbox: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); const [b, j2] = this.arg(nodes, j); const c = this.colorOf(this.str(a).trim(), null); flow.html('<span class="cbox"' + (c ? ' style="background:' + c + '"' : "") + ">" + this.inline(b, this.innerCtx(ctx)) + "</span>", ctx.st); return j2; },
  // (a library's name is kept with the packages': tikz.mjs knows which change TikZ's own tips and distances. {a,b} or [a,b])
  usetikzlibrary: function (nodes, i) { const o = this.opt(nodes, i), [a, j] = o[0] ? o : this.arg(nodes, i); for (const l of this.str(a).split(/[\s,]+/)) this.loads.add("lib:" + l); return j; },
  usepgflibrary: function (nodes, i) { return CMDS.usetikzlibrary.call(this, nodes, i); },
  // (TikZ's styles for the document's pictures, kept for tikz.mjs; at most TIKZ_LIMITS.TIKZSET bytes of them, in UTF-8)
  tikzset: function (nodes, i) { const [a, j] = this.arg(nodes, i); const t = this.tikzStr(a); const n = (this.tikzStyles ? this.tikzBytes + 1 : 0) + utf8Len(t); if (n <= TIKZ_LIMITS.TIKZSET) { this.tikzStyles = (this.tikzStyles ? this.tikzStyles + "," : "") + t; this.tikzBytes = n; } else this.problem("not-rendered", "\\tikzset past " + TIKZ_LIMITS.TIKZSET / 1024 + " KiB"); return j; },
  definecolor: function (nodes, i) { const [a, j] = this.arg(nodes, i); const [m, j2] = this.arg(nodes, j); const [v, j3] = this.arg(nodes, j2); const n = this.str(a).trim(), spec = [this.str(m).trim(), this.str(v)], c = this.parseColor(...spec); if (c) { this.colors[n] = c; this.colorSpecs[n] = spec; } return j3; },
  ...Object.fromEntries(Object.entries(NAMES).map(([k, v]) => [k + "name", function (nodes, i, ctx, flow) { flow.text(v, ctx.st); return i; }])),
  // (\addcontentsline{toc}{section}{..}: a line of the contents, or of the list of figures (lof) or tables (lot), its number a \numberline's)
  newtheorem: function (nodes, i, ctx) {
    const [star, j0] = this.star(nodes, i);
    const [a, j1] = this.arg(nodes, j0); const [sh, j2] = this.opt(nodes, j1); const [t, j3] = this.arg(nodes, sh ? j2 : j1); const [w, j4] = this.opt(nodes, j3);
    const name = this.str(a).trim();
    const s = sh ? this.str(sh).trim() : null;
    this.thms[name] = { title: this.str(t).trim().replace(/[{}\\]/g, ""), shared: (Object.hasOwn(this.thms, s) && this.thms[s].shared) || s, within: w ? this.str(w).trim() : null, style: this.thmStyle, star };
    // (its counter, its own; reset with the one it is within)
    const th = this.thms[name], W = th.within;
    if (!star && !th.shared && !Object.hasOwn(this.ctr, name)) this.ctr[name] = 0;
    if (W && !star) (this.subs[W] ??= []).push(name);
    void ctx; return w ? j4 : j3;
  },
  theoremstyle: function (nodes, i) { const [a, j] = this.arg(nodes, i); const s = this.str(a).trim(); this.thmStyle = s === "definition" ? "definition" : s === "remark" ? "remark" : "plain"; return j; },
  // (KOMA's options given later, as if the class's)
  KOMAoptions: function (nodes, i) { const [a, j] = this.arg(nodes, i), o = "," + this.str(a); this.clsOpt += o; this.komaPrefix(o); return j; },
  DeclareMathOperator: function (nodes, i) {
    const [star, j0] = this.star(nodes, i); const [a, j1] = this.arg(nodes, j0); const [b, j2] = this.arg(nodes, j1);
    const cs = this.str(a).trim(), sink = [], prev = this.citeSink;
    this.citeSink = sink;
    try { if (/^\\[A-Za-z]+$/.test(cs)) this.macros[cs] = "\\operatorname" + (star ? "*" : "") + "{" + this.mathStr(b) + "}"; } finally { this.citeSink = prev; }
    if (sink.length && /^\\[A-Za-z]+$/.test(cs)) (this.opCites ??= Object.create(null))[cs.slice(1)] = sink;
    return j2;
  },
  setlength: function (nodes, i, ctx) {
    const [a, j] = this.arg(nodes, i), [b, j2] = this.arg(nodes, j), nm = this.str(a).trim();
    if (nm === "\\unitlength") { const v = dimPt(this.str(b)); if (v) this.unitlength = v; }
    else this.setLen(ctx, nm, b);
    return j2;
  },
  settowidth: setTo, settoheight: setTo, settodepth: setTo,
  advance: arith, multiply: arith, divide: arith,
  newlength: newLen, newdimen: newLen, newskip: newLen,
  addtolength: function (nodes, i, ctx) { const [a, j] = this.arg(nodes, i), [b, j2] = this.arg(nodes, j), nm = this.str(a).trim(); this.setLen(ctx, nm, b, true); return j2; },
  linethickness: function (nodes, i) { const [, j] = this.arg(nodes, i); return j; },
  thicklines: function (nodes, i) { return i; }, thinlines: function (nodes, i) { return i; },
  includegraphics: function (nodes, i, ctx, flow) {
    const [, j0] = this.star(nodes, i); const [o, j1] = this.opt(nodes, j0); const [a, j2] = this.arg(nodes, o ? j1 : j0);
    const name = this.str(a).trim(); const opts = o ? this.str(o) : "";
    let style = "";
    const wm = /width\s*=\s*([^,]+)/.exec(opts); const hm = /height\s*=\s*([^,]+)/.exec(opts); const sm = /scale\s*=\s*([0-9.]+)/.exec(opts);
    if (wm) { const d = this.dim(wm[1], ctx); if (d) style += "width:" + d + ";"; }
    else if (hm) { const d = this.dim(hm[1], ctx); if (d) style += "height:" + (d.endsWith("vh") ? (parseFloat(d) / 2).toFixed(1) + "vh" : d) + ";"; }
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
  // (the first one is BibTeX's, for a .bbl made from a .bib, bib.ts; not one in a title's field)
  bibliographystyle: function (nodes, i) { const [a, j] = this.arg(nodes, i); if (!this.inTF && !this.inPreamble) this.bst ??= this.str(a).trim(); return j; },
  bibliography: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.block('<div class="placeholder">[bibliography from ' + esc(this.str(a)) + ".bib: BibTeX is not run]</div>"); return j; },
  printindex: function (nodes, i, ctx, flow) { flow.block('<div class="placeholder">[index: not generated in this prototype]</div>'); return i; },
  includepdf: function (nodes, i, ctx, flow) { const [, j0] = this.opt(nodes, i); const [a, j] = this.arg(nodes, j0); flow.block('<div class="placeholder">[included PDF: ' + esc(this.str(a)) + "]</div>"); return j; },
  bibnote: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); this.footnote({ kids: a }, ctx, flow); return j; },
  nocite: function (nodes, i) { const [a, j] = this.arg(nodes, i); this.cited(null, this.str(a)); return j; },
  // (\footnotemark steps the footnote counter and prints it, as LaTeX; \footnotemark[n], a number by now (the machine's),
  //  prints n, the counter left; what isn't one, \ref{fn:a}, as it reads. In a title's field the next of the title's
  //  marks, without a note, and [n] as its notes are marked)
  footnotemark: function (nodes, i, ctx, flow) {
    const [o, j] = this.opt(nodes, i), t = o ? this.str(o).trim() : "", tf = this.inTF && !this.fm, num = /^[+-]?\d+$/.test(t);
    if (tf && !o) { this.sec({ cmd: "thanks", kids: [] }, ctx, flow); return j; }
    const k = !o ? this.noteMark((this.stepCtr("footnote"), this.ctr.footnote), false)[0] : num && tf && +t >= 0 ? "\ufdd0" + (-1 - t) + "\ufdd0" : num ? this.noteMark(+t, false)[0] : this.inline(o, ctx);
    if (k !== "") flow.html("<sup>" + k + "</sup>", ctx.st); return j;
  },
  centerline: function (nodes, i, ctx, flow) { const [a, j] = this.arg(nodes, i); flow.block('<div class="center"><div class="p al-c">' + this.inline(a, ctx) + "</div></div>"); return j; },
  bibitem: function (nodes, i) { const [, j0] = this.opt(nodes, i); const [, j] = this.arg(nodes, j0); return j; },
  begin: function (nodes, i) { return i; }, end: function (nodes, i) { return i; },
};
// (a document's own math symbols and font declarations: \DeclareSymbolFont, \DeclareMathSymbol (mathsymbols.mjs))
Object.assign(CMDS, symbolCommands(() => mathfix));
// (a title command after the title, in a class whose \maketitle ends them (titleOff): its words, set as text; the AMS
//  classes' \date still takes its own, and prints nothing)
for (const k of ["title", "author", "date", "keywords", "subjclass"]) { const f = CMDS[k]; CMDS[k] = function (nodes, i, ...a) { return this.titleOff() && !(k === "date" && this.ams()) ? i : f.call(this, nodes, i, ...a); }; }
// (\and where it isn't between authors: the word in the AMS classes, a dot in llncs's key words, a space after LaTeX's title)
CMDS.and = function (nodes, i, ctx, flow) { const off = this.titleOff(); if (this.inKw || off) flow.html(this.ams() ? " and " : off ? " " : " · ", ctx.st); else this.unk("and", flow, ctx.st); return i; };
// (\arabic{equation} and the like in the text, \theequation's or a theorem's: the renderer's value; any other counter, and
//  a number LaTeX refuses, said as before)
for (const f of ["arabic", "roman", "Roman", "alph", "Alph", "fnsymbol"]) CMDS[f] = function (nodes, i, ctx, flow) {
  const [a, j] = this.arg(nodes, i), s = this.str(a), c = s.trim(), v = this.ctrVal(c), L = s !== c && this.enumOf(c);
  // (\theenumi, told by THE_ITEM's space from an \arabic{enumi} of the document's: with enumitem the item's label)
  if (L?.ref) { flow.html(this.theOf(L), ctx.st); return j; }
  // (\thepage, \arabic{page}: the page isn't known until the document is laid out in pages, so the mark says so, as
  //  \pageref's; data-thepage for a pass after layout; but the number the document has just set)
  if (c === "page" && v === undefined) { flow.html('<span class="thepage" data-thepage="" title="page numbers aren\u2019t known until the document is laid out in pages">#</span>', ctx.st); return j; }
  if (v === undefined || (f !== "arabic" && v < 0) || (/lph$/.test(f) && v > 26)) { this.unk(f, flow, ctx.st); return i; }
  flow.text(labelFill("\\" + f + "*", v), ctx.st); return j;
};
Renderer.prototype.makebox = function (nodes, i, ctx, flow, framed) {
  let j = i, o, w = null, pos = "c";
  [o, j] = this.opt(nodes, j); if (o) w = this.dim(o, ctx); const wide = w && o;
  if (o) { const [p, j2] = this.opt(nodes, j); if (p) { pos = this.str(p).trim()[0] || "c"; j = j2; } }
  const [a, j3] = this.arg(nodes, j);
  const al = pos === "l" ? "left" : pos === "r" ? "right" : pos === "s" ? "justify" : "center";
  flow.html('<span class="' + (framed ? "tex-fbox mkbox" : "mkbox") + '" style="' + (w ? "width:" + w + ";" : "") + "text-align:" + al + '">' + this.inline(a, this.inBox(ctx, wide)) + "</span>", ctx.st);
  return j3;
};
// (the lengths' code, engine/lengths.mjs, is a chunk too, installed by the host (installLengths) as the tables' is: a
//  document's own lengths, sums and expressions of them, \kern's and \hskip's amounts and the assignments. Until then such
//  a length is none, an assignment not read, and the render says it needs it (needLengths). A number and a unit, or a share
//  of the line, is read here)
export function installLengths(m) { m.install(Renderer.prototype, { CMDS, LENGTHS, SIZE_EM, PT, CAT, isCs, catOf, codeOf, cssDim }); }
Object.assign(Renderer.prototype, {
  setLen() {}, boxw() {}, gapRunin(s, ctx, was) { if ((s.match(/\\[A-Za-z@]+/g) ?? []).some((n) => this.lenNames.has(n))) this.needLengths = true; return was; }, dimText(s) { this.needLengths = true; return cssDim(s); }, theLen() { this.needLengths = true; return ""; },
  lengthAssign(nodes, i) { this.needLengths = true; return i; }, dimen(nodes, i) { this.needLengths = true; return ["", i]; },
});
// (a length for CSS, from its text. abs: a height or the like, where CSS has no share of the line)
Renderer.prototype.dim = function (a, ctx, abs) {
  const s = typeof a === "string" ? a : this.str(a);
  return !/\S/.test(s) || /^\s*-?[\d.]+\s*(?:p[tcx]|[cm]m|in|bp|sp|e[mx]|\\textheight)\s*$/.test(s) || (!abs && (!ctx?.pctw || ctx.pctw === "cell") && /^\s*-?[\d.]+\s*\\(?:textwidth|linewidth|columnwidth|hsize)\s*$/.test(s)) ? cssDim(s) : this.dimText(s, ctx, abs);
};
// (the context of a box as wide as its text, \fbox's and \raisebox's, or of one of its own width, \makebox[w]'s: \linewidth
//  is still the line's)
Renderer.prototype.inBox = function (ctx, w) { return Object.assign(this.innerCtx(ctx), { pctw: (w && this.boxw(w, ctx)) || "none" }); };
// (a length register given as an amount, \kern\parindent or \hspace{\parindent}: the preview doesn't keep registers'
//  values, so the register is said, as it was before such registers went quiet in the text, and the space is none)
// (\hspace{\parindent}, \vspace{-\baselineskip}: an amount the preview can't size, a register other than the widths
//  cssDim knows, said; a written amount it can't read stays as before)
Renderer.prototype.unknownLength = function (a, css) {
  if (css) return;
  const m = /^[-+\s]*(?:[0-9.]+\s*|\\numexpr[-\s\d]+\\relax\s*)?\\([A-Za-z@]+)\s*(?:(?:\\relax|plus|minus)[^]*)?$/i.exec(typeof a === "string" ? a : this.str(a));
  if (m && LENGTHS.has(m[1])) this.problem("command", m[1]);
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
  if (model === "cmyk" && ok(nums, 4, 1)) { const [c, m, y, k] = nums; return "rgb(" + [c, m, y].map((x) => Math.round(255 * (1 - Math.min(1, x + k)))).join(",") + ")"; }
  return null;
};

// ------------------------------------------------------------------ entry
export function render(events, intern, opts) {
  let R = new Renderer(opts), chunks;
  // (after an edit, the last render's labels and bibliography for a reference ahead of its label: one run instead of two,
  //  kept when each such reference is what this run's own give. Otherwise as from the start)
  if (opts.refs) {
    R.prior = opts.refs; R.fromPrior = [];
    chunks = R.run(events, intern); R.prior = null;
    const same = R.fromPrior.every(([n, nat, s]) => { const was = R.nat; R.nat = nat; try { return R.resolveRef(n, "tex") === s; } finally { R.nat = was; } });
    if (!same) { R = new Renderer(opts); chunks = null; }
  }
  chunks ??= R.run(events, intern);
  // (a \cite or \ref in math ahead of its entry or label: a second run, as LaTeX's, with the first's labels and
  //  bibliography for those (mathRef): only when one of their keys is known by the end; once, so a document costs at most two
  //  runs, three with a \tag that holds one)
  if (R.mathAhead?.some((n) => R.refKeys(n).some(Boolean))) {
    const again = () => { const R2 = new Renderer(opts); R2.prior = { labels: R.labels, bib: R.bib, refs: R.refs }; chunks = R2.run(events, intern); return R2; }, was = R;
    R = again();
    // (a \tag whose own \ref or \cite was ahead is right in the second run's labels: a third, as LaTeX's)
    for (const [k, L] of R.labels) if (L.tex !== was.labels.get(k)?.tex) { R = again(); break; }
  }
  // (hyperref's targets: the first of each name in the page kept, later ones dropped, as a link goes to one place)
  const seen = new Set();
  for (let k = 0; k < chunks.length; k++) if (chunks[k].includes('<span id="h')) chunks[k] = chunks[k].replace(HT_SPAN, (m) => (seen.has(m) ? "" : (seen.add(m), m)));
  KGEN = Math.max(20000, 2 * R.stats.formulas);
  const cites = R.citeKeys();
  cites.bst = R.bst ?? "";
  // (natbib's part in a .bbl made from a .bib: undefined until its chunk is there)
  cites.nat = R.natFor ?? (R.needNatbib ? undefined : null);
  const unknown = [...R.unknown].sort((a, b) => b[1] - a[1]).slice(0, 40);
  return { chunks, chunkPos: R.chunkPos, sageItems: R.sageItems, sageStates: R.sageStates, imageRefs: [...R.imageRefs], inputMisses: R.inputMisses, frames: R.frameList, problems: R.pre.concat(R.problems), cites, beamer: R.cls === "beamer",
    needBeamer: !beamer && (R.cls === "beamer" || !!R.needBeamer),
    needExam: !!R.needExam,
    needBoxes: !!R.needBoxes,
    needFigures: !figures && !!R.needFigures,
    needTables: !!R.needTables, needLengths: !!R.needLengths,
    needFrontmatter: !frontmatter && !!R.needFrontmatter,
    needAlgorithms: !!R.needAlgorithms,
    page: R.cls === "beamer" ? null : pageOf(R.cls, R.clsOpt, R.geom ?? null, geometry),
    needGeometry: !geometry && !!R.geom && R.cls !== "beamer",
    needJournals: !journals && !!R.needJournals,
    needLists: !lists && !!R.needLists, needInternals: !!R.needInternals,
    needMath: !mathfix && !!R.needMath,
    needNatbib: !!R.needNatbib,
    needRefNames: !!R.needRefNames,
    autoKinds: R.autoKinds, refs: { labels: R.labels, bib: R.bib },
    needSageShow: !sageShow && R.sageItems.length > 0,
    stats: Object.assign({}, R.stats, { unknown, labels: R.labels.size, refs: R.refs.length, toc: R.toc.length, sageItems: R.sageItems.length }) };
}
