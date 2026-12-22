// A text/latex output as JupyterLab (4.6.7) reads it: text with equations in it, not one equation. `$...$` and `\(...\)`
// are in the line, `$$...$$`, `\[...\]` and an environment (`\begin{align}...\end{align}`, its own delimiters) displayed;
// `\$` is a dollar sign. A delimiter inside braces or after a backslash doesn't close an equation (`$\text{$a$}$` is
// one), and one never closed is text.
const OPEN = [["$$", "$$", true], ["$", "$", false], ["\\(", "\\)", false], ["\\[", "\\]", true]];
const BEGIN = /\\begin\{([A-Za-z]+\*?)\}/y;
// (each opening may read to the end for its closing: past this many units read in all, the rest is text, so a hostile
//  output costs a bounded multiple of its length)
const MAX_READ = 32;

/** The parts in order: a string (text), or {tex, raw, display} (an equation, `raw` as written). */
export function latexParts(src) {
  const parts = [];
  let text = "", i = 0, budget = MAX_READ * (src.length + 1024);
  const push = (raw, tex, display) => { if (text) parts.push(text); text = ""; parts.push({ tex, raw, display }); i += raw.length; };
  // (where `close` stands from `at` on, outside braces and escapes, or -1)
  const find = (close, at) => {
    let depth = 0;
    for (let j = at; j < src.length; j++) {
      if (--budget < 0) return -1;
      if (depth === 0 && src.startsWith(close, j)) return j;
      if (src[j] === "\\") j++;
      else if (src[j] === "{") depth++;
      else if (src[j] === "}" && depth) depth--;
    }
    return -1;
  };
  const environment = () => {
    BEGIN.lastIndex = i;
    const name = BEGIN.exec(src)?.[1];
    if (!name) return 0;
    const open = `\\begin{${name}}`, close = `\\end{${name}}`;
    let depth = 1, at = i + open.length;
    for (;;) {
      const end = src.indexOf(close, at);
      budget -= (end < 0 ? src.length : end) - at;
      if (end < 0 || budget < 0) return 0;
      for (let b = src.indexOf(open, at); b >= 0 && b < end; b = src.indexOf(open, b + 1)) depth++;
      at = end + close.length;
      if (--depth === 0) return at - i;
    }
  };
  while (i < src.length) {
    const n = src[i] === "\\" ? environment() : 0;
    if (n) { const raw = src.slice(i, i + n); push(raw, raw, true); continue; }
    const d = src[i] === "$" || src[i] === "\\" ? OPEN.find(([open]) => src.startsWith(open, i)) : null;
    if (d) {
      const [open, close, display] = d, end = find(close, i + open.length);
      if (end >= 0) { push(src.slice(i, end + close.length), src.slice(i + open.length, end), display); continue; }
      text += open;
      i += open.length;
    } else if (src.startsWith("\\$", i)) { text += "$"; i += 2; }
    else if (src[i] === "\\") { text += src.slice(i, i + 2); i += 2; }
    else text += src[i++];
  }
  if (text) parts.push(text);
  return parts;
}
