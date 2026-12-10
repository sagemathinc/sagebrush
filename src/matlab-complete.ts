// Tab completion at a MATLAB prompt or in a MATLAB cell (src/interactive.ts completeIn): the identifier before
// the caret, completed from the functions Sagebrush implements (lib/_matlab.py's table of built-ins, _B, read
// when asked: the lazily loaded ones included, and the statement built-ins the compiler handles itself, src/matlab.ts
// WORKSPACE_FNS), the functions, scripts, classes and namespaces on the search path (and in the current folder),
// MATLAB's keywords and the workspace's variables (and functions defined at the prompt or in a cell). Never Python's
// names: the language is MATLAB's, and a Python function or module in the shared workspace isn't one of its names
// (lib/_matlab.py foreign). After a dot, a struct's fields; in a quoted argument of a function that takes a file
// name, the current folder's files (audit B1297).
import { R } from "./compile";
import { DASH_COMMANDS, WORKSPACE_FNS, pyName } from "./matlab";

const KEYWORDS = ["break", "case", "catch", "classdef", "continue", "else", "elseif", "end", "for", "function", "global", "if", "otherwise", "parfor", "persistent", "return", "spmd", "switch", "try", "while"];

// (the statement built-ins: isvarname_ws is the compiler's own, no MATLAB name)
const STATEMENTS = [...WORKSPACE_FNS].filter((n) => n !== "isvarname_ws");

// the functions some quoted arguments of are file or folder names, completed from the current folder, and which:
// the positions of the file arguments among the arguments that aren't '-option's, as each function's page has them
// ("all": every one), and an argument right after '-file' (whos -file f.mat). MATLAB's own list is its functions'
// signatures; these are the file functions Sagebrush has and their common companions (Codex on #9843: a
// readmatrix option's value or fopen's permission is no file name)
const FILE_ARGS: Record<string, number[] | "all"> = {
  addpath: "all", audioread: [0], audiowrite: [0], cd: [0], copyfile: [0, 1], csvread: [0], csvwrite: [0], delete: "all", dir: [0],
  dlmread: [0], dlmwrite: [0], edit: "all", exist: [0], fileread: [0], fopen: [0], importdata: [0], imread: [0], imwrite: [1],
  isfile: [0], isfolder: [0], load: [0], ls: [0], mkdir: [0], movefile: [0, 1], open: "all", readcell: [0], readlines: [0],
  readmatrix: [0], readtable: [0], rmdir: [0], rmpath: "all", run: [0], save: [0], type: "all", what: [0], who: [], whos: [],
  writecell: [1], writelines: [1], writematrix: [1], writetable: [1],
};
// (the ones that read ~ as the home folder: cd, and addpath's and rmpath's folders; the others read a folder ~)
const HOME_FNS = new Set(["cd", "addpath", "rmpath"]);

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

/** lib/_matlab_files.py's `f`(...args): the names on the search path or the files in a folder; [] where it can't be read. */
function files(f: "path_names" | "file_names", ...args: (string | boolean)[]): string[] {
  try {
    return R.toArray(R.callObj(R.getattr(R.importModule("_matlab_files"), f), args)).filter((n: any) => typeof n === "string");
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
  // (_k_ + a name that is no Python keyword is a name of its own, not a MATLAB variable: Python's _k_s = 0 is no s)
  const ml = (k: string) => (k.startsWith("_k_") && pyName(k.slice(3)) === k ? k.slice(3) : k);
  return Object.keys(main)
    .filter((k) => IDENT.test(ml(k)) && matlabValue(main[k]))
    .map(ml);
}

/** The fields of the struct `path` (s, or s.a.b) names in the workspace, [] if it names no struct: each name before
 * the last a scalar struct's field. */
function fields(main: any, path: string): string[] {
  try {
    const Struct = R.getattr(R.importModule("_matlab"), "Struct");
    const [first, ...rest] = path.split(/\s*\.\s*/);
    // (the name as MATLAB's compiler stores it: src/matlab.ts pyName)
    const k = pyName(first);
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
  // (inside a character vector or string: a file name in a file function's file argument, load('da; else no names)
  if (lit) return isFileArg(lit) ? fileNames(line, lit) : [[], m?.[0] ?? ""];
  const word = m?.[0] ?? "", before = line.slice(0, line.length - word.length);
  // (a field after "s." or "s.a.", spaces around the dots too (s .a), a struct's in the workspace: all of them after
  // the dot)
  const dot = /(?<![\w.)\]}'"]\s*)([A-Za-z]\w*(?:\s*\.\s*[A-Za-z]\w*)*)\s*\.\s*$/.exec(before);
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
  if (lit && isFileArg(lit) && fileNames(line, lit)[0].length) return null;
  return lit ? [[word + "\t"], word] : null;
}

/** Whether the literal `lit` is a file argument of its function (FILE_ARGS). */
function isFileArg(lit: Literal): boolean {
  const spec = FILE_ARGS[lit.fn];
  if (!spec) return false;
  let pos = 0, afterFile = false;
  for (const a of lit.prev) {
    const t = /^(['"])(.*)\1$/s.exec(a)?.[2] ?? a;
    if (t.startsWith("-")) afterFile = t.toLowerCase() === "-file";
    else pos++, afterFile = false;
  }
  return afterFile || spec === "all" || spec.includes(pos);
}

/** The files completing the file name typed in `lit`, the literal `line` ends inside: [names, the text typed], each
 * name written as the literal spells it (a quote doubled: 'O''Brien.txt'), as is the text typed. */
function fileNames(line: string, lit: Literal): [string[], string] {
  const typed = line.slice(lit.start + 1), q = line[lit.start];
  const names = files("file_names", typed.split(q + q).join(q), HOME_FNS.has(lit.fn));
  return [names.map((n) => n.split(q).join(q + q)), typed];
}

// The '...' or "..." literal the end of `s` is inside, null outside one: where it starts (its quote) and the function
// it's an argument of ("" for none): the name before the innermost "(" it's in, or a command's (load 'x); doubled
// quotes stay in. A ' is a transpose after a value
// (an identifier, a number, a closing bracket, a transpose or a literal), with spaces between too, outside [ ] and
// { } (MATLAB's rule; audit B1297: length('ab') ' is a transpose); inside [ ] or { }, a space before it starts a
// literal, as does a space after a statement's first word (command syntax: disp 'x').
type Literal = { start: number; fn: string; prev: string[] };
function literal(s: string): Literal | null {
  let q: string | null = null, start = 0;
  const brackets: string[] = [], at: number[] = [], commas: number[][] = [];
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
    // (a comment, or a continuation's (...) rest of the line: to the line's end; a whole cell may come, a notebook's)
    if (c === "%" || (c === "." && s.startsWith("...", i))) {
      const nl = s.indexOf("\n", i);
      if (nl < 0) return null;
      i = c === "%" ? nl - 1 : nl;
      continue;
    }
    if (c === "[" || c === "{" || c === "(") brackets.push(c), at.push(i), commas.push([]);
    else if (c === "]" || c === "}" || c === ")") brackets.pop(), at.pop(), commas.pop();
    else if (c === "," && brackets.length) commas[commas.length - 1].push(i);
    else if (!brackets.length && (c === ";" || c === "," || c === "\n")) stmt = i + 1;
    if (c === '"') q = c;
    else if (c === "'" && !transpose(s, i, brackets[brackets.length - 1], stmt)) q = c;
    if (q) start = i;
  }
  if (q === null) return null;
  // (a call's argument: the name before its "(", spaces between too (fileread ('x'); a grouping ( ) around the
  // argument is no call: fileread(('x'); the arguments before it, by the commas at its level
  let k = brackets.length - 1;
  const callee = (j: number) => /(?<![\w.])([A-Za-z]\w*)\s*$/.exec(s.slice(0, at[j]))?.[1];
  const cut = (j: number) => commas[j].length ? commas[j][commas[j].length - 1] : at[j];
  while (k > 0 && brackets[k] === "(" && brackets[k - 1] === "(" && !commas[k].length && !callee(k) && !s.slice(cut(k - 1) + 1, at[k]).trim()) k--;
  if (k >= 0 && brackets[k] === "(") {
    const cuts = [at[k], ...commas[k]], prev = cuts.slice(1).map((c, j) => s.slice(cuts[j] + 1, c).trim());
    return { start, fn: callee(k) ?? "", prev };
  }
  if (k >= 0) return { start, fn: "", prev: [] };
  // (a command's: load -mat 'x, its words before the literal)
  const cmd = /^\s*([A-Za-z]\w*)[ \t]+(?![ \t=(])(.*)$/s.exec(s.slice(stmt, start));
  return cmd ? { start, fn: cmd[1], prev: cmd[2].match(/'(?:[^']|'')*'|"(?:[^"]|"")*"|\S+/g) ?? [] } : { start, fn: "", prev: [] };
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
  // (a command: its first argument a literal, or a dash option of one of src/matlab.ts's DASH_COMMANDS, as its lexer
  // reads load -mat 'x'; but a keyword starts no command: if 'x' ' == 120 transposes)
  const cmd = /^\s*([A-Za-z]\w*)[ \t]+('|-[A-Za-z])/.exec(s.slice(stmt, i + 1));
  if (inner === undefined && cmd && !KEYWORDS.includes(cmd[1]) && (cmd[2] === "'" || DASH_COMMANDS.has(cmd[1]))) return false;
  return true;
}
