// Tab completion at a MATLAB prompt or in a MATLAB cell (src/interactive.ts completeIn): the identifier before
// the caret, completed from the functions Sagebrush implements (lib/_matlab.py's table of built-ins, _B, read
// when asked: the lazily loaded ones included, and the statement built-ins the compiler handles itself, src/matlab.ts
// WORKSPACE_FNS), the functions, scripts, classes and namespaces on the search path (and in the current folder),
// MATLAB's keywords and the workspace's variables (and functions defined at the prompt or in a cell). Never Python's
// names: the language is MATLAB's, and a Python function or module in the shared workspace isn't one of its names
// (lib/_matlab.py foreign). After a dot, a struct's fields; in a quoted argument of a function that takes a file
// name, the current folder's files (audit B1297).
import { R } from "./compile";
import { WORKSPACE_FNS } from "./matlab";

const KEYWORDS = ["break", "case", "catch", "classdef", "continue", "else", "elseif", "end", "for", "function", "global", "if", "otherwise", "parfor", "persistent", "return", "spmd", "switch", "try", "while"];

// (the statement built-ins: isvarname_ws is the compiler's own, no MATLAB name)
const STATEMENTS = [...WORKSPACE_FNS].filter((n) => n !== "isvarname_ws");

// the functions a quoted argument of is a file or folder name, completed from the current folder (MATLAB's own
// list is its functions' signatures; these are the file functions Sagebrush has and their common companions)
const FILE_FNS = new Set(["addpath", "audioread", "cd", "copyfile", "csvread", "delete", "dir", "dlmread", "edit", "exist", "fileread", "fopen", "importdata", "imread", "isfile", "isfolder", "load", "ls", "mkdir", "movefile", "open", "readcell", "readlines", "readmatrix", "readtable", "rmdir", "rmpath", "run", "save", "type", "what", "who", "whos"]);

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

/** lib/_matlab_files.py's `f`(arg): the names on the search path or the files in a folder; [] where it can't be read. */
function files(f: "path_names" | "file_names", arg: string): string[] {
  try {
    return R.toArray(R.callObj(R.getattr(R.importModule("_matlab_files"), f), [arg])).filter((n: any) => typeof n === "string");
  } catch {
    return [];
  }
}

/** Whether `v`, a value in the workspace, is a MATLAB one: not another language's function, class or module
 * (lib/_matlab.py foreign, as src/matlab.ts inWorkspace sees the workspace). */
function matlabValue(v: any): boolean {
  try {
    return !R.callObj(R.getattr(R.importModule("_matlab"), "foreign"), [v]);
  } catch {
    return true;
  }
}

/** The workspace's names: main's MATLAB values, a Python keyword's mangled name (src/matlab.ts pyName, "_k_" + the
 * name) as MATLAB spells it; no private or runtime names (those start with "_" or "$"). */
function workspace(main: any): string[] {
  return Object.keys(main)
    .filter((k) => IDENT.test(k.startsWith("_k_") ? k.slice(3) : k) && matlabValue(main[k]))
    .map((k) => (k.startsWith("_k_") ? k.slice(3) : k));
}

/** The fields of the struct `path` (s, or s.a.b) names in the workspace, [] if it names no struct: each name before
 * the last a scalar struct's field. */
function fields(main: any, path: string): string[] {
  try {
    const Struct = R.getattr(R.importModule("_matlab"), "Struct");
    const [first, ...rest] = path.split(".");
    const k = Object.prototype.hasOwnProperty.call(main, "_k_" + first) ? "_k_" + first : first;
    if (!Object.prototype.hasOwnProperty.call(main, k)) return [];
    let v = main[k];
    for (const f of rest) {
      if (!R.builtins.isinstance(v, Struct)) return [];
      const a = R.toArray(R.getattr(v, "a"));
      if (a.length !== 1 || !R.toArray(R.getattr(v, "fields")).includes(f)) return [];
      v = R.getitem(a[0], f);
    }
    return R.builtins.isinstance(v, Struct) ? R.toArray(R.getattr(v, "fields")).filter((n: any) => typeof n === "string") : [];
  } catch {
    return [];
  }
}

/** [matches, the identifier they replace] for `line`, the text before the caret. */
export function matlabCompletions(main: any, line: string): [string[], string] {
  const m = /[A-Za-z]\w*$/.exec(line);
  const lit = literal(line);
  // (inside a character vector or string: a file name in a file function's argument, load('da; else no names)
  if (lit) {
    if (!FILE_FNS.has(lit.fn)) return [[], m?.[0] ?? ""];
    const text = line.slice(lit.start + 1);
    return [files("file_names", text), text];
  }
  const word = m?.[0] ?? "", before = line.slice(0, line.length - word.length);
  // (a field after "s." or "s.a.", a struct's in the workspace: all of them after the dot)
  const dot = /(?<![\w.)\]}'"])([A-Za-z]\w*(?:\.[A-Za-z]\w*)*)\.$/.exec(before);
  if (dot) return [fields(main, dot[1]).filter((n) => n.startsWith(word)).sort(), word];
  if (!word) return [[], ""];
  // (another dot, or the middle of a longer token such as "3e" or "x_1": nothing to offer)
  if (/[.\w]$/.test(before)) return [[], word];
  const hits = new Set<string>();
  for (const n of [...workspace(main), ...builtins(), ...STATEMENTS, ...KEYWORDS]) if (n.startsWith(word)) hits.add(n);
  for (const n of files("path_names", word)) hits.add(n);
  return [[...hits].sort(), word];
}

/** At a terminal prompt, Tab inside a character vector or string is a character of it, as MATLAB's Command Window
 * inserts it (audit B1297): [[the text before the caret's last word and a tab], that word], the one completion
 * readline inserts in place; null outside a literal, and in a file function's argument that names files
 * (load('da), which matlabCompletions completes.  The prompt's own (src/cli.ts): a notebook or Jupyter cell
 * keeps the editor's Tab. */
export function matlabPromptTab(line: string): [string[], string] | null {
  const word = /[A-Za-z]\w*$/.exec(line)?.[0] ?? "";
  const lit = literal(line);
  if (lit && FILE_FNS.has(lit.fn) && files("file_names", line.slice(lit.start + 1)).length) return null;
  return lit ? [[word + "\t"], word] : null;
}

// The '...' or "..." literal the end of `s` is inside, null outside one: where it starts (its quote) and the function
// it's an argument of ("" for none): the name before the innermost "(" it's in, or a command's (load 'x); doubled
// quotes stay in. A ' is a transpose after a value
// (an identifier, a number, a closing bracket, a transpose or a literal), with spaces between too, outside [ ] and
// { } (MATLAB's rule; audit B1297: length('ab') ' is a transpose); inside [ ] or { }, a space before it starts a
// literal, as does a space after a statement's first word (command syntax: disp 'x').
function literal(s: string): { start: number; fn: string } | null {
  let q: string | null = null, start = 0;
  const brackets: string[] = [], at: number[] = [];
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
    if (c === "%") return null;
    if (c === "[" || c === "{" || c === "(") brackets.push(c), at.push(i);
    else if (c === "]" || c === "}" || c === ")") brackets.pop(), at.pop();
    else if (!brackets.length && (c === ";" || c === "," || c === "\n")) stmt = i + 1;
    if (c === '"') q = c;
    else if (c === "'" && !transpose(s, i, brackets[brackets.length - 1], stmt)) q = c;
    if (q) start = i;
  }
  if (q === null) return null;
  const inner = brackets[brackets.length - 1];
  const fn = inner === "(" ? /(?<![\w.])([A-Za-z]\w*)$/.exec(s.slice(0, at[at.length - 1]))?.[1]
    : inner === undefined ? /^\s*([A-Za-z]\w*)[ \t]+(?![ \t=(])/.exec(s.slice(stmt, start))?.[1] : undefined;
  return { start, fn: fn ?? "" };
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
