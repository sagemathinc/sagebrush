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
  // (a \DeclareMathSymbol \mathalpha letter from an upright text font, outside a math alphabet: upright; inside one,
  //  fix() writes it in the alphabet's font)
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
const TEXT = "text|mbox|textrm|textbf|textit|textsf|texttt|textnormal|textup|textmd|emph|hbox|intertext|shortintertext";
const TEXT_CMD = new RegExp("\\\\(?:" + TEXT + ")(?![A-Za-z@])\\s*\\{", "g");

const ALPHA_SYM = /^\{\\mathord\{\\mathfixalpha\{[A-Za-z0-9]\}\}\}$/;
// (what a \mathalpha letter meets, as pdflatex's fonts show: an alphabet, for its argument; a font declaration, to the
//  end of its group; and what starts again outside any alphabet: a text or box command's argument (text, a formula in
//  it an ordinary one; a box's after its lengths or colors), and the arguments LaTeX sets as a formula of their own)
const ALPHABET = /^\\math(?:bf|sf|tt|it|rm|normal|cal|bb|frak|scr)$/, DECL = /^\\(?:bf|sf|tt|it|rm|cal)$/;
const TEXT_ARG = new RegExp("^\\\\(?:" + TEXT + "|[fh]box|[lrc]lap|tag|(raisebox|colorbox)|(fcolorbox))$");
const OWN_FORMULA = /^\\(?:boxed|substack|(?:over|under)(?:brace|bracket|(?:left|right|leftright)arrow)|operatorname(?:withlimits)?|smash|math[lrc]lap|boldsymbol|bm|pmb|[bx]?cancel)$/;
function alphabetLetters(src, macros, names) {
  // (the group being read: the alphabet in it now, as KaTeX's source up to its letter (now), and as the group or cell
  //  began (start); text, not a formula; rows, a \\ ends a cell; opt, a [...] argument; then, what its next argument is.
  //  A letter is written in its own font (\mathbf{A}), so it doesn't matter where KaTeX ends a declaration)
  let g = { now: "", start: "" }, out = "", from = 0;
  const outer = [], args = new Map(), tok = /\\(?:[A-Za-z]+|[^])|[{}$&[\]]/g;
  const push = (now, o) => { outer.push(g); g = { now, start: now, ...o }; };
  const pop = () => { const o = g; g = outer.pop() ?? g; return o; };
  const skip = (i, star) => { while (/\s/.test(src[i] ?? "") || (star && src[i] === "*")) i++; return i; };
  for (let m; (m = tok.exec(src)); ) {
    const t = m[0], at = m.index, end = at + t.length, arg = args.get(at);
    if (t === "{" || (t === "[" && arg?.opt)) push(arg ? arg.now : g.now, { text: arg ? arg.text : g.text, rows: arg?.rows, opt: t === "[", then: arg?.then });
    else if (t === "}" || (t === "]" && g.opt)) { const { then } = pop(); if (then) args.set(skip(end), then); }
    else if (t === "$") { if (g.text) push(""); else pop(); }
    else if (t === "\\(") push("");
    else if (/^\\(?:\)|right|end|endgroup|egroup)$/.test(t)) pop();
    else if (g.text) continue;
    else if (names.has(t)) {
      const now = arg ? arg.now : g.now;
      if (now) { out += src.slice(from, at) + "{\\mathord{" + now + macros[t].match(/mathfixalpha\{(.)\}/)[1] + "}}}"; from = end; }
    } else if (/^\\(?:left|begingroup|bgroup)$/.test(t)) push(g.now);
    else if (t === "\\begin") push("", { rows: true });
    else if (t === "&" || t === "\\middle" || (g.rows && (t === "\\\\" || t === "\\cr"))) g.now = g.start;
    // (a command the document declares as a symbol is its own, whatever its name; its \newcommands are expanded by now)
    else if (Object.hasOwn(macros, t)) continue;
    else if (ALPHABET.test(t)) args.set(skip(end), { now: t + "{" });
    else if (DECL.test(t)) g.now = "{" + t + " ";
    // (an optional argument: a root's index, after which its radicand is a formula of its own too; \smash's; an arrow's label)
    else if (t === "\\sqrt" || OWN_FORMULA.test(t)) {
      const i = skip(end, true), own = { now: "", rows: t === "\\substack" };
      if (src[i] === "[" && /^\\s[qm]/.test(t)) args.set(i, { now: "", opt: true, then: own }); else if (t !== "\\sqrt") args.set(i, own);
    } else if (/^\\x\w*(?:arrow|harpoon|equal|mapsto|tofrom)/.test(t)) args.set(skip(end), { now: g.now, opt: true });
    else if ((m = TEXT_ARG.exec(t))) {
      const last = { now: "", text: true }, one = { now: "", then: last };
      args.set(skip(end, true), m[2] ? { now: "", then: one } : m[1] ? one : last);
    }
  }
  return out + src.slice(from);
}
/** The formula's source made one KaTeX reads, where that keeps its meaning. `macros`: the document's own; a command
 * the document defines is its own and left alone. */
export function fix(src, macros = {}) {
  const own = (name) => Object.hasOwn(macros, "\\" + name);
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
  //  not, or after a font declaration (\bf): that alphabet's letter (\mathbf{\Foo} a bold A), as LaTeX's math alphabets
  //  take a \mathalpha symbol; elsewhere its macro's \mathrm. \boldsymbol and \bm change the math version, which a
  //  declared symbol font doesn't follow, so they aren't alphabets here)
  const alpha = Object.keys(macros).filter((k) => typeof macros[k] === "string" && ALPHA_SYM.test(macros[k]));
  if (alpha.length) src = alphabetLetters(src, macros, new Set(alpha));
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
