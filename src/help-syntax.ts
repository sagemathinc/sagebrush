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
// As textwrap.dedent: lines end at \n only (a lone \r stays inside its line),
// and a line is blank when Python's str.isspace() says so (U+0085 and
// U+001C-U+001F are whitespace there, U+FEFF is not, unlike JS's \s).
const PY_BLANK = /^[\t\n\v\f\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]*$/;
export function leadingIndent(src: string): string {
  const lines = src.split("\n");
  let margin: string | null = null;
  for (const line of lines) {
    if (PY_BLANK.test(line)) continue;
    const indent = /^[ \t]*/.exec(line)![0];
    let k = 0;
    if (margin === null) k = indent.length;
    else while (k < margin.length && margin[k] === indent[k]) k++;
    margin = indent.slice(0, k);
    if (margin === "") return src;
  }
  if (!margin) return src;
  const n = margin.length;
  return lines.map((l) => (PY_BLANK.test(l) ? "" : l.slice(n))).join("\n");
}

// IPython's syntax in a notebook cell or interactive input: its common
// leading indent removed, magics (src/magic-syntax.ts) and help lines.
// The code magics run is then expanded in the parsed tree (magicTransform).
// In Sage mode, `time STATEMENT` is `%time STATEMENT` too, as in Sage.
// CRLF line ends are read as \n first, as the compiler reads them, so a magic's
// line or a help line ending in \r\n is recognized too.  `dedent` false: the
// caller has removed the indent already (cellIndent).
export function ipythonSyntax(src: string, sage = false, dedent = true): string {
  return helpSyntax(magicSyntax(dedent ? cellIndent(src) : src, sage));
}

// A cell's CRLF line ends read as \n and its common indent removed, as it runs.
// An analysis that reads non-breaking spaces as spaces does that after this: they
// are not indent when the cell runs (Codex round 1 on #10795).
export function cellIndent(src: string): string {
  return leadingIndent(src.replaceAll("\r\n", "\n"));
}
