// The math fix-ups: what a formula needs before KaTeX can draw it, for commands and column specifications KaTeX
// doesn't have. A chunk of its own (dist/sagebrush-latex-math.js, web/build.ts), fetched by the worker only for a
// document with a formula KaTeX failed on or with a command it doesn't know (render.mjs needMath), installed by the
// host (render.mjs installMathfix) and then rendered again; the CLI and the tests install it at once.
// What each does is what the package's documentation and TeX Live's output show (clean room: docs and output only).
// A fix-up is made only where it keeps the formula's meaning; anything else is left as written, so KaTeX's error, and
// check's problem, still say it.

/** KaTeX macros for commands KaTeX doesn't have. The document's own definitions win over these (render.mjs). */
export const MACROS = {
  // (LaTeX's \mbox: its argument as text, as KaTeX's \text, which also takes $...$ inside)
  "\\mbox": "\\text{#1}",
  // (\ensuremath{x} in a formula is x; in a formula's text it is made $x$ by fix() below)
  "\\ensuremath": "#1",
  // (dsfont's and bbm's double-struck letters: KaTeX's \mathbb; a digit, which \mathbb doesn't have, is fix()'s)
  "\\mathds": "\\mathbb{#1}",
  "\\mathbbm": "\\mathbb{#1}",
  // (amsxtra's and mathabx's \Tilde, a tilde accent)
  "\\Tilde": "\\tilde{#1}",
  // (a font reset and xspace's spacing: nothing to draw in a formula)
  "\\normalfont": "",
  "\\xspace": "",
  // (amsmath's \intertext and mathtools' \shortintertext: a line of text between the rows of an alignment, here a row
  //  of its own holding the text; \relax ends the row break, so a [ after it is the next row's, not a spacing)
  "\\intertext": "\\text{#1}\\\\\\relax",
  "\\shortintertext": "\\text{#1}\\\\\\relax",
  // (booktabs' rules in an array: KaTeX's \hline; their [width] and \addlinespace are fix()'s)
  "\\toprule": "\\hline",
  "\\midrule": "\\hline",
  "\\bottomrule": "\\hline",
  "\\addlinespace": "",
  // (small capitals: the text, in KaTeX's text font, which has none)
  "\\textsc": "\\text{#1}",
  // (the physics package's operators and its \grad and \curl; its \div and \Re/\Im are LaTeX's own symbols too and
  //  stay LaTeX's)
  "\\tr": "\\operatorname{tr}",
  "\\Tr": "\\operatorname{Tr}",
  "\\rank": "\\operatorname{rank}",
  "\\erf": "\\operatorname{erf}",
  "\\grad": "\\boldsymbol{\\nabla}",
  "\\curl": "\\boldsymbol{\\nabla}\\times",
  // (a \DeclareMathSymbol \mathalpha letter from an upright text font, outside a math alphabet: upright; inside one,
  //  fix() makes it the bare letter the alphabet draws)
  "\\mathfixalpha": "\\mathrm{#1}",
};

// (the end of a balanced {...} starting at i (s[i] === "{"), or -1)
function close(s, i) {
  for (let d = 0, j = i; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") { j++; continue; }
    if (c === "{") d++;
    else if (c === "}" && --d === 0) return j;
  }
  return -1;
}
// (the backslash at i starts a control sequence: not the second half of a \\)
const cs = (s, i) => { let n = 0; for (let j = i - 1; j >= 0 && s[j] === "\\"; j--) n++; return n % 2 === 0; };

// (what an inter-column insert may hold and still be dropped: spacing only, nothing that prints)
const SPACING = /\\(?:q?quad|[,;:! ]|enspace|thinspace|negthinspace|hfill?|hspace\*?\s*\{[^{}]*\}|kern\s*-?[\d.]+\s*[a-z]{2}|hskip\s*-?[\d.]+\s*[a-z]{2})(?![A-Za-z@])|~|\s/g;
// (what a cell's >{...} or <{...} may hold and still be dropped: spacing, and a style that changes no symbol)
const STYLE = /\\(?:displaystyle|textstyle|scriptstyle|scriptscriptstyle)(?![A-Za-z@])/g;
/** The most columns a written-out *{n}{...} may make. */
export const COLS_MAX = 256;

/** An array column specification KaTeX can read, or null when it can't be made one without changing the formula:
 * an @{..} or !{..} of spacing only, and a >{..} or <{..} of spacing or a math style, dropped; *{n}{cols} (or *n{cols})
 * written out, to at most COLS_MAX columns. An insert that prints (@{=}), a p, m or b column (its cells are text) and
 * anything larger: null. */
export function colspec(spec) {
  let out = "";
  for (let i = 0; i < spec.length; i++) {
    const c = spec[i];
    if ("@!<>".includes(c)) {
      let j = i + 1;
      while (spec[j] === " ") j++;
      const e = spec[j] === "{" ? close(spec, j) : -1;
      if (e < 0) return null;
      const body = spec.slice(j + 1, e).replace(SPACING, "");
      if ((c === "<" || c === ">" ? body.replace(STYLE, "") : body) !== "") return null;
      i = e;
    } else if (c === "*") {
      let j = i + 1;
      while (spec[j] === " ") j++;
      let n, k;
      if (spec[j] === "{") { const e1 = close(spec, j); if (e1 < 0) return null; n = Number(spec.slice(j + 1, e1).trim()); k = e1 + 1; }
      else { const m = /^\d+/.exec(spec.slice(j)); if (!m) return null; n = Number(m[0]); k = j + m[0].length; }
      while (spec[k] === " ") k++;
      const e2 = spec[k] === "{" ? close(spec, k) : -1;
      if (e2 < 0 || !Number.isInteger(n) || n < 0) return null;
      const inner = colspec(spec.slice(k + 1, e2));
      if (inner === null || out.length + inner.length * n > COLS_MAX) return null;
      out += inner.repeat(n);
      i = e2;
    } else if ("pmb".includes(c)) return null;
    else out += c;
    if (out.length > COLS_MAX) return null;
  }
  return out;
}

// (text-mode commands whose argument is text, where \ensuremath{x} is $x$)
const TEXT_CMD = /\\(?:text|mbox|textrm|textbf|textit|textsf|texttt|textsc|textnormal|textup|textmd|emph|hbox|intertext|shortintertext)(?![A-Za-z@])\s*\{/g;

// (a command's arguments read from src at i: an optional *, an optional [..], then up to `most` braced arguments;
//  null when fewer than `least` follow)
function args(src, i, least, most, star = true, opt = true) {
  let j = i, st = false, o = null;
  const ws = () => { while (src[j] === " " || src[j] === "\n" || src[j] === "\t") j++; };
  ws();
  if (star && src[j] === "*") { st = true; j++; ws(); }
  if (opt && src[j] === "[") { const e = src.indexOf("]", j); if (e < 0) return null; o = src.slice(j + 1, e); j = e + 1; ws(); }
  const a = [];
  while (a.length < most) {
    let k = j;
    while (src[k] === " " || src[k] === "\n" || src[k] === "\t") k++;
    if (src[k] !== "{") break;
    const e = close(src, k);
    if (e < 0) return null;
    a.push(src.slice(k + 1, e)); j = e + 1;
  }
  return a.length < least ? null : { star: st, opt: o, args: a, end: j };
}
// (a delimited argument: ( .. ), [ .. ] or | .. |, nesting the same delimiters and skipping braced groups)
function delimited(src, i) {
  let j = i;
  while (src[j] === " ") j++;
  const o = src[j], c = { "(": ")", "[": "]", "|": "|", "{": "}" }[o];
  if (!c) return null;
  if (o === "{") { const e = close(src, j); return e < 0 ? null : { o, c, body: src.slice(j + 1, e), end: e + 1 }; }
  for (let d = 0, k = j + 1; k < src.length; k++) {
    if (src[k] === "\\") { k++; continue; }
    if (src[k] === "{") { const e = close(src, k); if (e < 0) return null; k = e; continue; }
    if (o !== c && src[k] === o) d++;
    else if (src[k] === c) { if (d === 0) return { o, c, body: src.slice(j + 1, k), end: k + 1 }; d--; }
  }
  return null;
}
const LEFT = { "(": "\\left(", "[": "\\left[", "|": "\\left|", "{": "\\left\\{" }, RIGHT = { ")": "\\right)", "]": "\\right]", "|": "\\right|", "}": "\\right\\}" };

// The physics package's commands, as its documentation and TeX Live's output show them: \dv and \pdv (derivatives,
// [n] the order, one argument an operator, a third (\pdv) a mixed one, * inline), \dd, \comm and \acomm, \abs and
// \norm (* without growing delimiters), \expval/\ev, \mel, \qty, \order, \vb/\va/\vu, \ketbra/\dyad; and \uppercase
// of letters. Only a command (not the letters after a \\) and only one the document doesn't define.
const PHYS = /\\(dv|pdv|dd|comm|acomm|abs|norm|expval|ev|mel|qty|order|vb|va|vu|ketbra|dyad|uppercase|nicefrac)(?![A-Za-z@])/g;
/** How deep the physics rewrites nest, and how long their result may grow: beyond either, the rest is left as written
 * (KaTeX and check say it), never an unbounded string or stack. */
export const PHYS_DEPTH = 8, PHYS_MAX = 1 << 16;
function physics(src, own, depth = 0) {
  if (depth > PHYS_DEPTH) return src;
  // (a regex of its own per call: an argument is rewritten by a call within this one)
  const re = new RegExp(PHYS.source, "g");
  if (!re.test(src)) return src;
  re.lastIndex = 0;
  let out = "", at = 0;
  for (let m; (m = re.exec(src)); ) {
    const name = m[1], after = m.index + m[0].length;
    if (!cs(src, m.index) || own(name)) continue;
    let rep = null, end = after;
    // (an argument rewritten in turn; one whose rewrite would pass PHYS_MAX stays as written)
    const fx = (t) => { const r = physics(t, own, depth + 1); return r.length > PHYS_MAX ? t : r; };
    // (a delimiter pair: growing, or fixed-size for the starred form)
    const pair = (star, l, r, body) => (star ? l + body + r : "\\left" + l + body + "\\right" + r);
    if (name === "dv" || name === "pdv") {
      const r = args(src, after, 1, name === "pdv" ? 3 : 2);
      if (r) {
        const d = name === "dv" ? "\\mathrm{d}" : "\\partial", n = r.opt ? "^{" + fx(r.opt) + "}" : "", [f, x, y] = r.args.map(fx);
        if (r.args.length === 3) rep = r.star ? d + "^{2} " + f + "/" + d + " " + x + " " + d + " " + y : "\\frac{" + d + "^{2} " + f + "}{" + d + " " + x + " " + d + " " + y + "}";
        // (the variable braced, so its power is the variable's: \dv[2]{f}{x_1} is d^2 f / d x_1^2)
        else if (r.star) rep = r.args.length === 1 ? d + n + "/" + d + " {" + f + "}" + n : d + n + " " + f + "/" + d + " {" + x + "}" + n;
        else rep = r.args.length === 1 ? "\\frac{" + d + n + "}{" + d + " {" + f + "}" + n + "}" : "\\frac{" + d + n + " " + f + "}{" + d + " {" + x + "}" + n + "}";
        end = r.end;
        // (a derivative with its function given takes a following (..) as its own: TeX Live draws the derivative only)
        if (r.args.length >= 2) { const p = delimited(src, end); if (p && p.o === "(") end = p.end; }
      }
    } else if (name === "dd") {
      const r = args(src, after, 0, 1, false);
      if (r) { rep = "\\mathop{}\\!\\mathrm{d}" + (r.opt ? "^{" + fx(r.opt) + "}" : "") + (r.args.length ? "{" + fx(r.args[0]) + "}" : ""); end = r.end; }
    } else if (name === "comm" || name === "acomm") {
      const r = args(src, after, 2, 2, true, false);
      if (r) { const [a, b] = r.args.map(fx); rep = name === "comm" ? pair(r.star, "[", "]", a + "," + b) : pair(r.star, "\\{", "\\}", a + "," + b); end = r.end; }
    } else if (name === "abs" || name === "norm") {
      const r = args(src, after, 1, 1, true, false);
      if (r) { const [l, rr] = name === "abs" ? ["\\lvert ", "\\rvert "] : ["\\lVert ", "\\rVert "]; rep = pair(r.star, l, rr, fx(r.args[0])); end = r.end; }
    } else if (name === "expval" || name === "ev") {
      const r = args(src, after, 1, 2, true, false);
      if (r) {
        const [a, p] = r.args.map(fx), bar = r.star ? "|" : "\\middle|";
        rep = r.args.length === 1 ? pair(r.star, "\\langle ", "\\rangle ", a) : pair(r.star, "\\langle ", "\\rangle ", p + bar + a + bar + p);
        end = r.end;
      }
    } else if (name === "mel") {
      const r = args(src, after, 3, 3, true, false);
      if (r) { const [a, o, b] = r.args.map(fx), bar = r.star ? "|" : "\\middle|"; rep = pair(r.star, "\\langle ", "\\rangle ", a + bar + o + bar + b); end = r.end; }
    } else if (name === "ketbra" || name === "dyad") {
      const r = args(src, after, 1, 2, true, false);
      if (r) { const [a, b] = r.args.map(fx); rep = pair(r.star, "|", "\\rangle ", a) + "\\!" + pair(r.star, "\\langle ", "|", b ?? a); end = r.end; }
    } else if (name === "qty") {
      // (only physics' own delimiters: \qty(..), [..], |..|; a braced \qty is also siunitx's quantity, \qty{5}{m}, so it
      //  is left as written)
      const r = delimited(src, after);
      // (and \qty[options]{..}: siunitx's options before its number, a [..] followed by a brace, left as written too)
      if (r && r.o !== "{" && !(r.o === "[" && /^\s*\{/.test(src.slice(r.end)))) { rep = LEFT[r.o] + fx(r.body) + RIGHT[r.c]; end = r.end; }
    } else if (name === "order") {
      const r = args(src, after, 1, 1, true, false);
      if (r) { rep = "\\mathcal{O}" + pair(r.star, "(", ")", fx(r.args[0])); end = r.end; }
    } else if (name === "vb" || name === "va" || name === "vu") {
      // (physics' vectors: bold upright, or bold italic starred; \va an arrow over it, \vu a hat)
      const r = args(src, after, 1, 1, true, false);
      if (r) { const a = fx(r.args[0]), b = r.star ? "\\boldsymbol{" + a + "}" : "\\mathbf{" + a + "}"; rep = name === "vb" ? b : name === "va" ? "\\vec{" + b + "}" : "\\hat{" + b + "}"; end = r.end; }
    } else if (name === "uppercase") {
      // (TeX's \uppercase of plain letters and digits, a \relax in them dropped: \uppercase{ii\relax} is II)
      const r = args(src, after, 1, 1, false, false);
      if (r && /^[A-Za-z0-9 ]*(\\relax\s*)?$/.test(r.args[0])) { rep = r.args[0].replace(/\\relax\s*$/, "").toUpperCase(); end = r.end; }
    } else if (name === "nicefrac") {
      // (nicefrac's slanted a/b; its optional argument is a font command applied to both, \nicefrac[\mathbb]{R}{Z} is
      //  the double-struck R/Z; braced, so a script after it is the fraction's)
      const r = args(src, after, 2, 2, false, true);
      if (r) { const f = (r.opt ?? "").trim(), [a, b] = r.args.map((t) => (f ? f + "{" + fx(t) + "}" : fx(t))); rep = "{{}^{" + a + "}\\!/{}_{" + b + "}}"; end = r.end; }
    }
    if (rep === null) continue;
    out += src.slice(at, m.index) + rep;
    at = end;
    re.lastIndex = end;
    // (bounded: a result past PHYS_MAX leaves the whole formula as written)
    if (out.length > PHYS_MAX) return src;
  }
  return out + src.slice(at);
}

/** The formula's source made one KaTeX reads, where that keeps its meaning. `macros`: the document's own; a command
 * the document defines is its own and left alone. */
const ALPHA_SYM = /^\{\\mathord\{\\mathfixalpha\{[A-Za-z0-9]\}\}\}$/;
const ALPHABET = /\\math(?:bf|sf|tt|it|rm|normal|cal|bb|frak|scr)(?![A-Za-z@])/;
function alphabetLetters(src, macros, names) {
  const re = /\\math(?:bf|sf|tt|it|rm|normal|cal|bb|frak|scr)(?![A-Za-z@])\s*/g, edits = new Map();
  const tok = /\\([A-Za-z]+|[^A-Za-z])/y;
  const take = (at) => { tok.lastIndex = at; const t = tok.exec(src); return t && cs(src, at) ? t : null; };
  const letter = (cs) => "{\\mathord{" + macros[cs].match(/mathfixalpha\{(.)\}/)[1] + "}}";
  for (let m; (m = re.exec(src)); ) {
    if (!cs(src, m.index)) continue;
    const at = m.index + m[0].length;
    if (src[at] === "{") {
      const end = close(src, at);
      if (end < 0) continue;
      for (let i = at + 1; i < end; i++) if (src[i] === "\\") { const t = take(i); if (t && names.has(t[0])) edits.set(i, [i + t[0].length, letter(t[0])]); if (t) i += t[0].length - 1; }
    } else if (src[at] === "\\") { const t = take(at); if (t && names.has(t[0])) edits.set(at, [at + t[0].length, letter(t[0])]); }
  }
  for (const [a, [b, t]] of [...edits].sort((x, y) => y[0] - x[0])) src = src.slice(0, a) + t + src.slice(b);
  return src;
}
export function fix(src, macros = {}) {
  const own = (name) => Object.hasOwn(macros, "\\" + name);
  src = physics(src, own);
  // (a math alphabet given another as its argument, \\mathcal\\mathbb N: TeX Live draws neither, an ordinary N; only when
  //  the document defines neither name)
  if (src.includes("\\math")) src = src.replace(/\\(math(?:cal|bb|frak|scr|bf|rm|it|sf|tt))(?![A-Za-z@])\s*\\(math(?:cal|bb|frak|scr|bf|rm|it|sf|tt|bbm|ds))(?![A-Za-z@])\s*/g, (m, a, b, at, s) => (!cs(s, at) || own(a) || own(b) ? m : ""));
  // (booktabs: a rule's [width] dropped, as \hline takes none; \addlinespace[w]: none; \cmidrule[w](trim){a-b}, a
  //  partial rule: none (\\relax, so a [ after it is the row's text, not a row spacing). Only a command, not the letters after a \\, and not one the document defines)
  if (src.includes("rule") || src.includes("addlinespace")) {
    src = src.replace(/\\(toprule|midrule|bottomrule|addlinespace)(?![A-Za-z@])(\s*\[[^\]]*\])?/g, (m, name, opt, at, s) => (!opt || !cs(s, at) || own(name) ? m : "\\" + name + " "))
      .replace(/\\cmidrule(?![A-Za-z@])\s*(\[[^\]]*\]\s*)?(\([^)]*\)\s*)?\{[^{}]*\}/g, (m, w, t, at, s) => (!cs(s, at) || own("cmidrule") ? m : "\\relax "));
  }
  // (dsfont's and bbm's double-struck digit, \mathds{1} the indicator function: Unicode's double-struck digit, as
  //  \mathbb has no digits)
  if (src.includes("\\mathds") || src.includes("\\mathbbm")) {
    src = src.replace(/\\(mathds|mathbbm)(?![A-Za-z@])\s*\{\s*([0-9])\s*\}/g, (m, name, d, at, s) => (!cs(s, at) || own(name) ? m : "\\mathrm{" + String.fromCodePoint(0x1d7d8 + Number(d)) + "}"));
  }
  // (\ensuremath{x} in a text argument, outside its $...$: $x$, a formula in the text)
  if (src.includes("\\ensuremath") && !own("ensuremath")) {
    // (each \ensuremath once, however many text commands hold it: \text{\textbf{... \ensuremath{x} ...}})
    const edits = new Map();
    for (let m; (m = TEXT_CMD.exec(src)); ) {
      const open = m.index + m[0].length - 1, end = close(src, open);
      if (!cs(src, m.index) || end < 0) continue;
      const re = /\\ensuremath(?![A-Za-z@])\s*\{/g;
      re.lastIndex = open + 1;
      for (let e; (e = re.exec(src)) && e.index < end; ) {
        const o = e.index + e[0].length - 1, c = close(src, o);
        if (c < 0 || c > end || !cs(src, e.index)) continue;
        let dollars = 0;
        for (let q = open + 1; q < e.index; q++) if (src[q] === "$" && cs(src, q)) dollars++;
        if (dollars % 2 === 0 && !edits.has(e.index)) edits.set(e.index, [e.index, c + 1, "$" + src.slice(o + 1, c) + "$"]);
        re.lastIndex = c + 1;
      }
    }
    TEXT_CMD.lastIndex = 0;
    for (const [a, b, t] of [...edits.values()].sort((x, y) => y[0] - x[0])) src = src.slice(0, a) + t + src.slice(b);
  }
  // (a \DeclareMathSymbol \mathalpha letter from an upright text font (OT1, T1) in a math alphabet's argument, braced or
  //  not: the bare letter, which the alphabet draws (\mathbf{\Foo} a bold A), as LaTeX's math alphabets take a \mathalpha
  //  symbol; elsewhere its macro's \mathrm. \boldsymbol and \bm change the math version, which a declared symbol font
  //  doesn't follow, so they aren't alphabets here)
  const alpha = Object.keys(macros).filter((k) => typeof macros[k] === "string" && ALPHA_SYM.test(macros[k]));
  if (alpha.length && ALPHABET.test(src)) src = alphabetLetters(src, macros, new Set(alpha));
  if (!src.includes("{array}") && !src.includes("{darray}") && !src.includes("{subarray}")) return src;
  // (an array's column specification: made one KaTeX reads, or left as written; its [t]/[b] position, which KaTeX
  //  doesn't take and which moves only the array, dropped)
  const re = /\\begin\s*\{(array|darray|subarray)\}(\s*\[[^\]]*\])?\s*\{/g;
  let out = "", at = 0;
  for (let m; (m = re.exec(src)); ) {
    if (!cs(src, m.index)) continue;
    const open = m.index + m[0].length - 1, e = close(src, open);
    if (e < 0) break;
    const spec = colspec(src.slice(open + 1, e));
    if (spec === null) { re.lastIndex = open + 1; continue; }
    out += src.slice(at, m.index) + "\\begin{" + m[1] + "}{" + spec + "}";
    at = e + 1;
    re.lastIndex = at;
  }
  return out + src.slice(at);
}

// (what a slot of a symbol font draws, for a document's \DeclareMathSymbol (engine/mathsymbols.mjs), as pdflatex draws
//  it (Dec 19 2026): by font family, a table (wncyr10, the AMS Cyrillic font: "58 is Sha, the Tate-Shafarevich group's
//  letter, and "78 its lower case; its medium upright shape only); else by encoding, letters and digits at their ASCII
//  slots in the text encodings (OT1, T1: upright, italic or bold by the font's series and shape) and letters in the math
//  italic one (OML: italic or bold italic; its digits are old-style figures KaTeX doesn't have). Anything else: null,
//  and the command is said)
export const SYMBOL_FONTS = { wncy: { 0x58: "Ш", 0x78: "ш" } };
const SYM_CLASS = { mathord: 1, mathalpha: 1, mathop: 1, mathbin: 1, mathrel: 1, mathopen: 1, mathclose: 1, mathpunct: 1 };
// (a slot as LaTeX writes it: "58 hexadecimal, '130 octal, `X a character code, or decimal; null past 255 or unread)
export function slotOf(s) {
  const m = /^(?:"([0-9A-Fa-f]+)|'([0-7]+)|`\\?(.)|([0-9]+))$/.exec(s.trim());
  if (!m) return null;
  const v = m[1] ? parseInt(m[1], 16) : m[2] ? parseInt(m[2], 8) : m[3] ? m[3].codePointAt(0) : parseInt(m[4], 10);
  return v <= 255 ? v : null;
}
// (the slot's character as KaTeX draws it: alpha true for \mathalpha, which a math alphabet (\mathbf) may change, as
//  LaTeX's; a \mathord keeps its own font)
export function symbolSlot(f, n, alpha) {
  const t = SYMBOL_FONTS[f.family], bold = /^b/.test(f.series ?? "m"), shape = f.shape ?? "n";
  if (t) return Object.hasOwn(t, n) && !bold && shape === "n" ? "\\text{" + t[n] + "}" : null;
  const c = String.fromCharCode(n), letter = /^[A-Za-z]$/.test(c);
  if ((f.enc === "OT1" || f.enc === "T1") && (letter || /^[0-9]$/.test(c))) {
    const font = shape === "n" ? (bold ? "\\mathbf" : alpha && letter ? "\\mathfixalpha" : "\\mathrm") : shape === "it" && !bold ? "\\mathit" : null;
    return font && font + "{" + c + "}";
  }
  if (f.enc === "OML" && letter && shape === "it") return bold ? "\\boldsymbol{" + c + "}" : alpha ? c : "\\mathnormal{" + c + "}";
  return null;
}
// (\DeclareMathSymbol's macro: its class around what the slot draws, braced so it is one argument (x_\Sha, \sqrt\Sha);
//  a \mathop's limits above and below in a display and beside it in text, as TeX's; null when either is unknown)
export function mathSymbol(cls, f, slot) {
  const c = cls.replace(/^\\/, ""), n = slotOf(slot), b = Object.hasOwn(SYM_CLASS, c) && n !== null ? symbolSlot(f, n, c === "mathalpha") : null;
  if (b === null) return null;
  return c === "mathop" ? "\\operatorname*{" + b + "}" : "{\\" + (c === "mathalpha" ? "mathord" : c) + "{" + b + "}}";
}
