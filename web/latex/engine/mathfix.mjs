// The math fix-ups: what a formula needs before KaTeX can draw it, for commands and column specifications KaTeX
// doesn't have. A chunk of its own (dist/sagebrush-latex-math.js, web/build.ts), fetched by the worker only for a
// document with a formula KaTeX failed on or with a command it doesn't know (render.mjs needMath), installed by the
// host (render.mjs installMathfix) and then rendered again; the CLI and the tests install it at once.
// What each does is what the package's documentation and TeX Live's output show (clean room: docs and output only).

/** KaTeX macros for commands KaTeX doesn't have. The document's own definitions win over these (render.mjs). */
export const MACROS = {
  // (LaTeX's \mbox: its argument as text, as KaTeX's \text, which also takes $...$ inside)
  "\\mbox": "\\text{#1}",
  // (\ensuremath{x} in a formula is x)
  "\\ensuremath": "#1",
  // (dsfont's and bbm's double-struck letters: KaTeX's \mathbb)
  "\\mathds": "\\mathbb{#1}",
  "\\mathbbm": "\\mathbb{#1}",
  // (amsxtra's and mathabx's \Tilde, a tilde accent)
  "\\Tilde": "\\tilde{#1}",
  // (font resets and xspace's spacing: nothing to draw in a formula)
  "\\normalfont": "",
  "\\xspace": "",
  // (amsmath's \intertext and mathtools' \shortintertext: a line of text between the rows of an alignment, here a row
  //  of its own holding the text)
  "\\intertext": "\\text{#1}\\\\",
  "\\shortintertext": "\\text{#1}\\\\",
  // (booktabs' rules in an array: KaTeX's \hline; \addlinespace's space: none)
  "\\toprule": "\\hline",
  "\\midrule": "\\hline",
  "\\bottomrule": "\\hline",
  "\\addlinespace": "",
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

/** An array column specification KaTeX can read: the array package's @{..}, !{..}, >{..} and <{..} dropped (the
 * text or spacing they put between or around columns), p{w}, m{w} and b{w} as l, and *{n}{cols} written out (n at
 * most 64). Anything else as it was. */
export function colspec(spec) {
  let out = "";
  for (let i = 0; i < spec.length; i++) {
    const c = spec[i];
    if ("@!><".includes(c) || "pmb".includes(c)) {
      let j = i + 1;
      while (spec[j] === " ") j++;
      const e = spec[j] === "{" ? close(spec, j) : -1;
      if (e < 0) { out += c; continue; }
      if ("pmb".includes(c)) out += "l";
      i = e;
    } else if (c === "*") {
      let j = i + 1;
      while (spec[j] === " ") j++;
      const e1 = spec[j] === "{" ? close(spec, j) : -1;
      let k = e1 + 1;
      while (spec[k] === " ") k++;
      const e2 = e1 >= 0 && spec[k] === "{" ? close(spec, k) : -1;
      const n = e2 >= 0 ? Number(spec.slice(j + 1, e1).trim()) : NaN;
      if (!(Number.isInteger(n) && n >= 0 && n <= 64)) { out += c; continue; }
      out += colspec(spec.slice(k + 1, e2)).repeat(n);
      i = e2;
    } else out += c;
  }
  return out;
}

/** The formula's source with each array-like environment's column specification made one KaTeX can read. */
export function fix(src) {
  // (booktabs: a rule's [width] dropped, as \hline takes none; \cmidrule(trim){a-b}, a partial rule: none)
  if (src.includes("rule")) src = src.replace(/\\(toprule|midrule|bottomrule)(?![A-Za-z@])\s*\[[^\]]*\]/g, "\\$1 ").replace(/\\cmidrule(?![A-Za-z@])\s*(\([^)]*\))?\s*(\[[^\]]*\])?\s*\{[^}]*\}/g, "");
  if (!src.includes("{array}") && !src.includes("{darray}") && !src.includes("{subarray}")) return src;
  const re = /\\begin\s*\{(array|darray|subarray)\}\s*(\[[^\]]*\]\s*)?\{/g;
  let out = "", at = 0;
  for (let m; (m = re.exec(src)); ) {
    const open = m.index + m[0].length - 1, e = close(src, open);
    if (e < 0) break;
    out += src.slice(at, open + 1) + colspec(src.slice(open + 1, e)) + "}";
    at = e + 1;
    re.lastIndex = at;
  }
  return out + src.slice(at);
}
