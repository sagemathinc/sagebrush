// IPython's help syntax in interactive input: a line `obj?` (or `?obj`)
// shows obj's signature and docstring, `obj??` also its source
// (lib/_pyjs_help.py).  Such a line is never valid Python; lines inside a
// triple-quoted string are left alone.
import { magicSyntax } from "./magic-syntax";
import { dropLeadingLines } from "./leading-lines";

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
// A cell with a line not indented has no margin and keeps its error.  Leading
// blank lines are kept here: ipythonCleanup drops a notebook cell's.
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

// A cell's common indent removed, then its line ends (\r\n, \r) read as \n, as
// it runs: as the compiler reads them, so `"""a\r\r\nb"""` keeps its two line
// ends, and after the dedent, which ends lines at \n only (Codex round 2 on #10795).
export function cellIndent(src: string): string {
  return leadingIndent(src).replace(/\r\n?/g, "\n");
}

// A Python or Sage cell as its analysis reads it.  As marimo's, a non-breaking
// space is read as a space (some frontends send them), but not in a cell whose
// common indent was removed: that one is read exactly as it runs, where U+00A0
// is no whitespace, so it can't define a name the run never defines (Codex
// rounds 1 and 2 on #10795).  Its help and magic lines are rewritten after.
export function analysisSource(src: string): string {
  const ran = cellIndent(src);
  return ran === src.replace(/\r\n?/g, "\n") ? ran.replaceAll("\u00a0", " ") : ran;
}

// A line of only whitespace, any str.isspace() character (a non-breaking space, U+3000, U+0085, a tab).
export const BLANK_LINE = /^[\t\v\f\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/;

// IPython 9's cleanup of a notebook cell (or a Jupyter kernel's input) on CPython 3.14: a line of only whitespace
// is made empty (textwrap.dedent), inside a string too, so `def f():` and a line of U+00A0 is incomplete input, not
// an invalid non-printable character; and its leading blank lines are dropped (src/leading-lines.ts), so an error's
// line numbers count from the first line that isn't blank.  A cell only: the Python prompt keeps the line, as
// CPython's does.
export function ipythonCleanup(src: string): string {
  const lines = dropLeadingLines(src).split("\n");
  // (IPython ends the cell with a line break before it blanks the last line: `def f():` and a line of spaces is
  //  incomplete input at line 2, as a cell ending in an empty line is, not at line 1)
  if (BLANK_LINE.test(lines[lines.length - 1])) lines.push("");
  return lines.map((l) => (BLANK_LINE.test(l) ? "" : l)).join("\n");
}
