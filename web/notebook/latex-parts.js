// A text/latex output as JupyterLab (4.6.7) reads it: text with equations in it, not one equation. `$...$` and `\(...\)`
// are in the line, `$$...$$`, `\[...\]` and an environment (`\begin{align}...\end{align}`, its own delimiters) displayed;
// in the text, `\$` is a dollar sign and `\\` a backslash. A delimiter inside braces or after a backslash doesn't close
// an equation (`$\text{$a$}$` is one), and one never closed is text.
//
// Two passes over the text, however many delimiters it has: one from the start pairs its braces and environments, one
// from the end notes for every position where the next closing of each kind is, outside the braces opened after it.

/** The longest text/latex read for equations, in UTF-16 units: a longer one is shown as its text. (The most one equation
 * may have in the isolated frame, output-shell/protocol.js mathChars; typesetting is what takes the time.) */
export const LATEX_MAX = 64 * 1024;

const DOLLAR = 36, SLASH = 92, LEFT = 123, RIGHT = 125, STAR = 42;
const blank = (c) => c === 32 || c === 9 || c === 10 || c === 13;
const letter = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);

// What JupyterLab's MathJax takes and KaTeX doesn't, or draws otherwise: no equation is numbered by itself (KaTeX numbers
// align, equation, gather and alignat, not their starred forms), a \label isn't shown, eqnarray is three columns, and
// multline, which KaTeX hasn't, its lines centred.
const AS = { align: "align*", equation: "equation*", gather: "gather*", alignat: "alignat*", eqnarray: "darray", "eqnarray*": "darray", multline: "gather*", "multline*": "gather*" };
const katexTex = (tex) => (!/\\(?:begin|label)/.test(tex) ? tex : tex.replace(/\\(?:(begin|end)\s*\{([a-z]+\*?)\}|label\s*\{[^{}]*\}|[^])/g, (all, which, name) => {
  if (!which) return all.startsWith("\\label") && all.length > 2 ? "" : all;
  return Object.hasOwn(AS, name) ? `\\${which}{${AS[name]}}${which === "begin" && AS[name] === "darray" ? "{rcl}" : ""}` : all;
}));

/** The parts in order: a string (text), or {tex, raw, display} (an equation, `raw` as written, `tex` as KaTeX is given it). `src` is a string (or,
 * in the tests, one whose reads are counted). */
export function latexParts(src, max = LATEX_MAX) {
  const n = src.length;
  if (!n) return [];
  if (n > max) return [src.slice(0, n)];
  const code = new Uint16Array(n + 2), escaped = new Uint8Array(n + 2);
  // (each brace's partner, and where the environment that begins at a position ends; 0: none)
  const partner = new Int32Array(n + 1), envEnd = new Int32Array(n + 1), braces = [], open = new Map();
  for (let i = 0; i < n; i++) code[i] = src.charCodeAt(i);
  const word = (i, s) => { for (let k = 0; k < s.length; k++) if (code[i + k] !== s.charCodeAt(k)) return false; return true; };
  for (let i = 0; i < n; i++) {
    if (escaped[i]) continue;
    if (code[i] === LEFT) braces.push(i);
    else if (code[i] === RIGHT) { if (braces.length) partner[braces.pop()] = i; }
    else if (code[i] === SLASH) {
      escaped[i + 1] = 1;
      const begins = word(i + 1, "begin");
      if (!begins && !word(i + 1, "end")) continue;
      // (TeX allows spaces before the brace: \begin {align})
      let from = i + (begins ? 6 : 4);
      while (blank(code[from])) from++;
      if (code[from++] !== LEFT) continue;
      let to = from;
      while (letter(code[to])) to++;
      if (to === from) continue;
      if (code[to] === STAR) to++;
      if (code[to] !== RIGHT) continue;
      const name = src.slice(from, to);
      if (begins) open.has(name) ? open.get(name).push(i) : open.set(name, [i]);
      else if (open.get(name)?.length) envEnd[open.get(name).pop()] = to + 1;
    }
  }
  // (the next closing of each kind from a position on, or n)
  const next = () => new Int32Array(n + 2).fill(n), dollar = next(), dollars = next(), paren = next(), bracket = next();
  for (let i = n - 1; i >= 0; i--) {
    const c = escaped[i] ? 0 : code[i];
    // (a brace: on after its partner; one never closed: nothing after it closes)
    const on = c === LEFT ? (partner[i] ? partner[i] + 1 : n) : i + 1;
    dollar[i] = c === DOLLAR ? i : dollar[on];
    dollars[i] = c === DOLLAR && code[i + 1] === DOLLAR ? i : dollars[on];
    paren[i] = c === SLASH && code[i + 1] === 41 ? i : paren[on];
    bracket[i] = c === SLASH && code[i + 1] === 93 ? i : bracket[on];
  }
  const parts = [];
  let text = "", from = 0, i = 0;
  const equation = (end, texFrom, texTo, display) => {
    text += src.slice(from, i);
    if (text) parts.push(text);
    text = "";
    parts.push({ tex: katexTex(src.slice(texFrom, texTo)), raw: src.slice(i, end), display });
    from = i = end;
  };
  while (i < n) {
    const c = code[i], d = code[i + 1];
    if (c !== DOLLAR && c !== SLASH) { i++; continue; }
    if (envEnd[i]) { equation(envEnd[i], i, envEnd[i], true); continue; }
    const width = c === DOLLAR && d !== DOLLAR ? 1 : 2, close = c === DOLLAR ? (width === 2 ? dollars : dollar) : d === 40 ? paren : d === 91 ? bracket : null;
    const at = close ? close[Math.min(i + width, n)] : n;
    if (at < n) { equation(at + width, i + width, at, c === DOLLAR ? width === 2 : d === 91); continue; }
    if (c === SLASH && (d === DOLLAR || d === SLASH)) { text += src.slice(from, i); from = i + 1; }
    i += width;
  }
  text += src.slice(from, n);
  if (text) parts.push(text);
  return parts;
}

/** The parts as the isolated frame's outputs (output-shell/protocol.js; its LIMITS): or null, for the caller to show the
 * text, when there is no equation, or they are more than a frame's message takes: too many, one too long, or too long
 * all together as the JSON they are sent as. */
export function frameOutputs(parts, limits) {
  const sent = parts.filter((p) => typeof p !== "string" || p.trim());
  if (!sent.some((p) => typeof p !== "string") || sent.length > limits.outputsPerRender || sent.some((p) => typeof p !== "string" && p.tex.length > limits.mathChars)) return null;
  const outputs = sent.map((p, i) => (typeof p === "string" ? { id: `o${i + 1}`, kind: "text", body: p.trim() } : { id: `o${i + 1}`, kind: "math", body: p.tex }));
  // (1,024: the rest of the message, its area's name and generation)
  return JSON.stringify(outputs).length + 1024 <= limits.messageChars ? outputs : null;
}
