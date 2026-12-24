// What an interactive prompt needs, shared by the CLI and the browser
// console: whether input is complete, and tab completion.
import { R } from "./compile";
import { parse, PySyntaxError } from "./parse";
import { matlabCompletions } from "./matlab-complete";
import { magmaCompletions } from "./magma-complete";
import { rillCompletions } from "./rill";

// IPython's help syntax (obj?): src/help-syntax.ts
import { helpSyntax, ipythonSyntax, ipythonCleanup, BLANK_LINE } from "./help-syntax";
export { helpSyntax, ipythonSyntax, ipythonCleanup };

// Is `src` an incomplete statement (more lines needed)?  The codeop rule:
// a syntax error that goes away or moves when more text could follow.
export function needsMore(src: string, opts: { sage?: boolean } = {}): boolean {
  const lines = src.split("\n");
  const last = lines[lines.length - 1];
  // (a line of only whitespace, U+0085 too, ends a block, as CPython's prompt reads it: a line of U+00A0 is then the
  //  statement's own error)
  const blank = (l: string) => l.trim() === "" || BLANK_LINE.test(l);
  // (a bracket or triple-quoted string still open goes on past a blank line, as CPython's prompt and IPython's
  //  check_complete read it: `def f():`, `    return (` and an empty line wants more)
  // (and so does a first statement whose code ends where a statement or a block must follow: a header with no body,
  //  `try:` with no except, a decorator alone. Reading that one statement, the error is then past the last line of
  //  code. A line of any other blank character, U+0085, is code: the statement's own error; so is a line continued by
  //  its backslash into the blank one, as codeop's compile_command has it)
  const open = () => {
    try {
      parse(ipythonSyntax(src, !!opts.sage) + "\n", "<stdin>", "exec", opts);
      return false;
    } catch (e: any) {
      if (!(e instanceof PySyntaxError)) return false;
      if (/was never closed|unterminated triple-quoted/.test(e.msg)) return true;
    }
    let code = lines.length;
    while (code > 0 && /^[ \t\f\r]*(#.*)?$/.test(lines[code - 1])) code--;
    if (/\\\r?$/.test(lines[code - 1] ?? "")) return false;
    try {
      parse(ipythonSyntax(src, !!opts.sage) + "\n", "<stdin>", "single", opts);
      return false;
    } catch (e: any) {
      return e instanceof PySyntaxError && e.lineno > code;
    }
  };
  // A compound statement (or decorated definition) ends with a blank line.
  if (/:\s*(#.*)?$/.test(lines[0]) || /^\s*@/.test(lines[0])) return !blank(last) || open();
  if (/\\$/.test(last)) return true;
  // A cell magic (%%time) takes the lines after it: they end with a blank line.
  if (/^\s*%%/.test(lines.find((l) => l.trim() !== "") ?? "")) return !blank(last);
  try {
    parse(ipythonSyntax(src, !!opts.sage) + "\n", "<stdin>", "exec", opts);
    return false;
  } catch (e: any) {
    return e instanceof PySyntaxError && /was never closed|unexpected EOF|unterminated triple-quoted|expected an indented block|incomplete input/.test(e.msg);
  }
}

// Completions of the identifier (or dotted name, or module after import)
// ending `line`: [matches, the text they replace].
export function complete(main: any, line: string, moduleNames: () => string[]): [string[], string] {
  const im = /^\s*(?:import|from)\s+([\w.]*)$/.exec(line);
  if (im) {
    const hits = moduleNames().filter((n) => n.startsWith(im[1]) && !n.startsWith("_")).sort();
    return [hits, im[1]];
  }
  const m = /([A-Za-z_][\w.]*)$/.exec(line);
  if (!m) return [[], line];
  const word = m[1];
  const dot = word.lastIndexOf(".");
  let names: string[] = [];
  try {
    if (dot < 0) {
      // (and Sage mode's names not loaded yet, which using one loads: R.lazyUnloaded)
      names = [...Object.keys(main).filter((k) => k[0] !== "$"), ...R.lazyUnloaded(main), ...Object.keys(R.builtins), "False", "None", "True", "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del", "elif", "else", "except", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "nonlocal", "not", "or", "pass", "raise", "return", "try", "while", "with", "yield"];
    } else {
      const objExpr = word.slice(0, dot);
      if (!/^[A-Za-z_][\w.]*$/.test(objExpr)) return [[], line];
      const obj = R.loader.exec(objExpr, main, "eval", "<completion>");
      names = R.toArray(R.builtins.dir(obj)).map((n: string) => objExpr + "." + n);
    }
  } catch {
    return [[], line];
  }
  const hits = [...new Set(names.filter((n) => n.startsWith(word) && !(n.slice(word.length).startsWith("_") && !word.endsWith("_") && n.lastIndexOf("._") > dot - 1 && !word.slice(dot + 1).startsWith("_"))))].sort();
  return [hits, word];
}

/** Tab completion in the session's language (the notebook, the Jupyter kernel and the CLI prompt all ask here):
 * MATLAB's names in MATLAB (src/matlab-complete.ts), Magma's in Magma, R's in R (src/rill.ts), Python's (complete) in
 * Python and Sage.
 * [matches, the text they replace]. */
export function completeIn(mode: string, main: any, line: string, moduleNames: () => string[]): [string[], string] {
  if (mode === "matlab") return matlabCompletions(main, line);
  // (Magma's names: src/magma-complete.ts, the magma agent's, joins here; until then nothing, as before)
  if (mode === "magma") return magmaCompletions(main, line);
  // (R's names, lib/_rill: the session's and Rill's, never Python's)
  if (mode === "r") return rillCompletions(line);
  return complete(main, line, moduleNames);
}
