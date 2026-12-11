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

// IPython's syntax in a notebook cell or interactive input: magics
// (src/magic-syntax.ts) and help lines.
// The code magics run is then expanded in the parsed tree (magicTransform).
// In Sage mode, `time STATEMENT` is `%time STATEMENT` too, as in Sage.
export function ipythonSyntax(src: string, sage = false): string {
  return helpSyntax(magicSyntax(src, sage));
}

// A line of only whitespace, any str.isspace() character (a non-breaking space, U+3000, U+0085, a tab).
export const BLANK_LINE = /^[\t\v\f\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/;

// IPython 9's cleanup of a notebook cell (or a Jupyter kernel's input) on CPython 3.14: a line of only whitespace
// is made empty (textwrap.dedent), inside a string too, so `def f():` and a line of U+00A0 is incomplete input, not
// an invalid non-printable character.  A cell only: the Python prompt keeps the line, as CPython's does.
export function ipythonCleanup(src: string): string {
  const lines = src.split("\n");
  // (IPython ends the cell with a line break before it blanks the last line: `def f():` and a line of spaces is
  //  incomplete input at line 2, as a cell ending in an empty line is, not at line 1)
  if (BLANK_LINE.test(lines[lines.length - 1])) lines.push("");
  return lines.map((l) => (BLANK_LINE.test(l) ? "" : l)).join("\n");
}
