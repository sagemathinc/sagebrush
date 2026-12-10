// IPython's help syntax in interactive input: a line `obj?` (or `?obj`)
// shows obj's signature and docstring, `obj??` also its source
// (lib/_pyjs_help.py).  Such a line is never valid Python; lines inside a
// triple-quoted string are left alone.
import { magicSyntax } from "./magic-syntax";

const HELP_LINE = /^(\s*)(\?{1,2})?([A-Za-z_][\w.]*(?:\[[^\]\n]*\])?(?:\(\))?)(\?{1,2})?\s*$/;
export function helpSyntax(src: string): string {
  if (!src.includes("?")) return src;
  let inString: string | null = null;
  return src
    .split("\n")
    .map((line) => {
      const before = inString;
      for (const m of line.matchAll(/'''|"""/g)) {
        if (inString === null) inString = m[0];
        else if (inString === m[0]) inString = null;
      }
      if (before !== null) return line;
      const m = HELP_LINE.exec(line);
      if (!m || !!m[2] === !!m[4]) return line;
      const level = (m[2] ?? m[4]).length;
      return `${m[1]}__pyjs_help__(${m[3]}, ${level}, ${JSON.stringify(m[3])})`;
    })
    .join("\n");
}

// IPython's leading_indent cleanup: the spaces and tabs every non-blank line
// starts with are removed (textwrap.dedent's margin), so a cell pasted with
// its surrounding indent runs; a line that is only whitespace becomes empty.
// A cell with a line not indented has no margin and keeps its error.  Unlike
// IPython, leading blank lines are kept, so line numbers stay the cell's.
export function leadingIndent(src: string): string {
  const parts = src.split(/(\r\n|\r|\n)/); // lines at even indices, their line ends between
  let margin: string | null = null;
  for (let i = 0; i < parts.length; i += 2) {
    if (!/\S/.test(parts[i])) continue;
    const indent = /^[ \t]*/.exec(parts[i])![0];
    let k = 0;
    if (margin === null) k = indent.length;
    else while (k < margin.length && margin[k] === indent[k]) k++;
    margin = indent.slice(0, k);
    if (margin === "") return src;
  }
  if (!margin) return src;
  const n = margin.length;
  return parts.map((p, i) => (i % 2 ? p : /\S/.test(p) ? p.slice(n) : "")).join("");
}

// IPython's syntax in a notebook cell or interactive input: its common
// leading indent removed, magics (src/magic-syntax.ts) and help lines.
// The code magics run is then expanded in the parsed tree (magicTransform).
// In Sage mode, `time STATEMENT` is `%time STATEMENT` too, as in Sage.
export function ipythonSyntax(src: string, sage = false): string {
  return helpSyntax(magicSyntax(leadingIndent(src), sage));
}
