// Tab completion at a MATLAB prompt or in a MATLAB cell (src/interactive.ts completeIn): the identifier before
// the caret, completed from the functions Sagebrush implements (lib/_matlab.py's table of built-ins, _B, read
// when asked: the lazily loaded ones included), MATLAB's keywords and the workspace's variables (and functions
// defined at the prompt or in a cell). Never Python's names: the language is MATLAB's. A name after a dot (a
// struct's field) isn't completed.
import { R } from "./compile";

const KEYWORDS = ["break", "case", "catch", "classdef", "continue", "else", "elseif", "end", "for", "function", "global", "if", "otherwise", "parfor", "persistent", "return", "spmd", "switch", "try", "while"];

// a MATLAB identifier: a letter, then letters, digits and underscores
const IDENT = /^[A-Za-z]\w*$/;

/** The built-ins' names (lib/_matlab.py _B), [] if the MATLAB library isn't loaded or can't be read. */
function builtins(): string[] {
  try {
    const B = R.getattr(R.importModule("_matlab"), "_B");
    return R.toArray(R.builtins.list(B)).filter((n: any) => typeof n === "string" && IDENT.test(n));
  } catch {
    return [];
  }
}

/** The workspace's names: main's, a Python keyword's mangled name (src/matlab.ts pyName, "_k_" + the name) as
 * MATLAB spells it; no private or runtime names (those start with "_" or "$"). */
function workspace(main: any): string[] {
  return Object.keys(main)
    .map((k) => (k.startsWith("_k_") ? k.slice(3) : k))
    .filter((k) => IDENT.test(k));
}

/** [matches, the identifier they replace] for `line`, the text before the caret. */
export function matlabCompletions(main: any, line: string): [string[], string] {
  const m = /[A-Za-z]\w*$/.exec(line);
  if (!m) return [[], ""];
  const word = m[0], before = line.slice(0, m.index);
  // (a field after "s.", or the middle of a longer token such as "3e" or "x_1": nothing to offer)
  if (/[.\w]$/.test(before)) return [[], word];
  // (inside a character vector or string: no names)
  if (inString(before)) return [[], word];
  const hits = new Set<string>();
  for (const n of [...workspace(main), ...builtins(), ...KEYWORDS]) if (n.startsWith(word)) hits.add(n);
  return [[...hits].sort(), word];
}

/** At a terminal prompt, Tab inside a character vector or string is a character of it, as MATLAB's Command Window
 * inserts it (audit B1297): [[the text before the caret's last word and a tab], that word], the one completion
 * readline inserts in place; null outside a literal.  The prompt's own (src/cli.ts): a notebook or Jupyter cell
 * keeps the editor's Tab. */
export function matlabPromptTab(line: string): [string[], string] | null {
  const word = /[A-Za-z]\w*$/.exec(line)?.[0] ?? "";
  return inString(line.slice(0, line.length - word.length)) ? [[word + "\t"], word] : null;
}

// Whether the end of `s` is inside a '...' or "..." literal; doubled quotes stay in. A ' is a transpose after a value
// (an identifier, a number, a closing bracket, a transpose or a literal), with spaces between too, outside [ ] and
// { } (MATLAB's rule; audit B1297: length('ab') ' is a transpose); inside [ ] or { }, a space before it starts a
// literal, as does a space after a statement's first word (command syntax: disp 'x').
function inString(s: string): boolean {
  let q: string | null = null;
  const brackets: string[] = [];
  let stmt = 0; // where the statement starts
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === q) {
        if (s[i + 1] === q) i++;
        else q = null;
      }
      continue;
    }
    if (c === "%") return false;
    if (c === "[" || c === "{" || c === "(") brackets.push(c);
    else if (c === "]" || c === "}" || c === ")") brackets.pop();
    else if (!brackets.length && (c === ";" || c === "," || c === "\n")) stmt = i + 1;
    if (c === '"') q = c;
    else if (c === "'" && !transpose(s, i, brackets[brackets.length - 1], stmt)) q = c;
  }
  return q !== null;
}

// Whether the ' at s[i] is a transpose: a value before it, and no space before it where a space separates elements
// ([ ] or { }) or makes a command (a statement's first word, then a space; and in a command, fprintf '%s\n' 'x',
// every argument after it)
function transpose(s: string, i: number, inner: string | undefined, stmt: number): boolean {
  let j = i - 1;
  while (j >= 0 && (s[j] === " " || s[j] === "\t")) j--;
  if (j < 0 || !/[\w)\]}.'"]/.test(s[j])) return false;
  // (a keyword is no value: case 'ab opens a literal; but end in an index is one, x(end)')
  const w = /[A-Za-z]\w*$/.exec(s.slice(0, j + 1));
  if (w && KEYWORDS.includes(w[0]) && !(w[0] === "end" && inner !== undefined)) return false;
  if (j === i - 1) return true;
  if (inner === "[" || inner === "{") return false;
  const cmd = /^\s*([A-Za-z]\w*)[ \t]+'/.exec(s.slice(stmt, i + 1));
  // (but a keyword starts no command: if 'x' ' == 120 transposes)
  if (inner === undefined && cmd && !KEYWORDS.includes(cmd[1])) return false;
  return true;
}
