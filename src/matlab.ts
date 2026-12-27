// MATLAB -> Python.  A lexer and parser for the MATLAB language, building a
// syntax tree, and an emitter producing Python that runs on lib/_matlab.py
// (MATLAB's values, operators, printing and built-in functions, over
// Sagebrush's numpy).  The Python is compiled by the usual pipeline, so MATLAB
// programs run wherever pyjs does: the CLI (--matlab), the notebook, browsers.
//
// The emitted code never contains text from the program except as Python
// string literals (JSON) and identifiers checked to be MATLAB names, so it is
// only Python: it reaches JavaScript no more than any Python does.
//
// Every operator is a call into the runtime (`a + b` is `_m.plus(a, b)`),
// because MATLAB's operators are defined on its own values (matrices, char
// arrays, cells), not Python's.  What is static is name resolution: in a
// function, a name assigned before (in the text, or anywhere in an enclosing
// loop) is a variable, any other name a function; at the top level (a
// script, a notebook cell), a name not assigned yet may still be a variable
// of the workspace, so it is looked up when it runs.  See design/matlab.md.

import { inBlockComment } from "./m-file";

export class MatlabSyntaxError extends Error {
  /** atEnd: the input ended where more was needed (an open block, bracket or continuation) */
  constructor(msg: string, public line: number, public col: number, public atEnd = false) {
    super(msg);
  }
}

// ------------------------------------------------------------------ lexer

type TokT = "num" | "str" | "dqstr" | "id" | "kw" | "op" | "nl" | "cmd" | "eof";
interface Tok {
  t: TokT;
  v: string;
  line: number;
  col: number;
  sp: boolean; // whitespace (or a continuation) right before it
  update?: boolean; // Octave read-modify-write target (analysis only)
  args?: string[]; // a command's words (format long)
  operand?: boolean; // a command only if its name is no variable (ls ./q)
  alt?: Tok[]; // such a command's text as what it is when its name is a variable: a statement, more after a dir *x';
  err?: string; // why such a line can't be a command
  cont?: boolean; // (the end of input) the input ended in a continuation, `...`
  jit?: boolean; // a %#jit comment follows it
}

const KEYWORDS = new Set(
  ("if elseif else end for parfor while switch case otherwise try catch break continue return function " +
    "global persistent endif endfor endwhile endfunction endswitch end_try_catch endparfor").split(" "),
);
const OCTAVE_ENDS = new Set(["endif", "endfor", "endwhile", "endfunction", "endswitch", "end_try_catch", "endparfor"]);

// longest first
const OPS = ["==", "~=", "!=", "<=", ">=", "&&", "||", ".*", "./", ".\\", ".^", ".'", "+", "-", "*", "/", "\\", "^", "<", ">",
  "&", "|", "~", "!", "=", "(", ")", "[", "]", "{", "}", ",", ";", ":", ".", "@", "?"];

// Commands written without parentheses whose first argument starts with '-'
// (save f -ascii); for any other name `x -1` is an expression.
const DASH_COMMANDS = new Set(["save", "load", "format", "warning", "pkg", "close", "clear", "clearvars", "hold", "print", "graphics_toolkit", "addpath", "profile", "geotickformat"]);

// Commands whose arguments are paths, patterns or options: `ls ./q`, `delete *.tmp`, `who -file f`.  By MATLAB's rule
// ("Choose Command Syntax or Function Syntax"), a name with a space before an operator and none after it is a command,
// unless it is a variable.  For names outside this list that stays an expression, `x -1`: a variable of an earlier
// cell is not known here.  (`..` is no operator, so it makes any name a command.)
const PATH_COMMANDS = new Set(("addpath cd chdir clear clearvars copyfile csvread delete diary dir dlmread doc edit fileattrib fileread " +
  "gunzip help importdata imread load ls mex mkdir movefile open readcell readlines readmatrix readtable rmdir rmpath run save type untar unzip what which who whos").split(" "));

/** whether a program may clear a variable as it runs */
const mayClear = (src: string) => /\b(clear\w*|eval\w*|feval|run)\b/.test(src);

/** whether the text at k, after `name` and a space, is a command's first word and not an operator and its operand */
function pathOperand(src: string, k: number, name: string): boolean {
  if (src.startsWith("...", k)) return false;
  if (src.startsWith("..", k)) return true;
  if (!PATH_COMMANDS.has(name)) return false;
  if (/[_$]/.test(src[k] ?? "")) return true;
  const op = /^(?:&&|\|\||\.[*/\\^']|[-+*/\\^~<>&|@.])/.exec(src.slice(k, k + 2))?.[0];
  // (an `=` is never a word here: ls =d and ls ==d are no commands)
  return !!op && op !== ".'" && !/[ \t=]/.test(src[k + op.length] ?? "");
}

/** whether the tokens so far make `name` a variable for certain where they end: a parameter, an output, a global or a
 * loop's variable there, or assigned by a statement that has run, not in another function nor in a branch that may not
 * have.  Else the emitter finds it in the function's text (isVar), or it is known when the line runs. */
function madeVariable(toks: Tok[], name: string): boolean {
  // (the function the tokens end in, or from its end on none of what stood before it: left to the emitter)
  let start = 0;
  for (let k = toks.length - 1; k >= 0 && !start; k--) if (toks[k].t === "kw" && toks[k].v === "function") start = k;
  const made = [false]; // (for each open block)
  const brackets: string[] = [];
  let first = true, multi = false, target = false, kw = "";
  for (let k = start; k < toks.length; k++) {
    const t = toks[k], open = made.length - 1;
    if (!brackets.length && (t.t === "nl" || (t.t === "op" && (t.v === ";" || t.v === ",")))) { first = true; multi = target = false; kw = ""; continue; }
    if (t.t === "op" && "([{".includes(t.v)) { if (first && t.v === "[") multi = true; brackets.push(t.v); }
    else if (t.t === "op" && ")]}".includes(t.v)) brackets.pop();
    else if (t.t === "op" && t.v === "=" && !brackets.length && target) made[open] = true;
    else if (t.t === "kw" && !brackets.length) {
      kw = t.v;
      if (kw === "end") {
        if (!open) return false;
        made.pop();
      } else if (["elseif", "else", "case", "otherwise", "catch"].includes(kw)) made[open] = false;
      else if (["if", "for", "parfor", "while", "switch", "try"].includes(kw)) made.push(false);
    } else if (t.t === "id" && t.v === name && !(toks[k - 1]?.t === "op" && toks[k - 1].v === ".")) {
      if (kw === "function" || kw === "global" || kw === "persistent") made[open] = true;
      // (a for loop's variable has a value after the loop too)
      else if ((kw === "for" || kw === "parfor") && (toks[k - 1].t === "kw" || (toks[k - 2]?.t === "kw" && brackets.length === 1))) made[open - 1] = true;
      else if (first || (multi && brackets.length === 1 && brackets[0] === "[")) target = true;
    }
    first = false;
  }
  return made.includes(true);
}

// The runtime spelling of a page-order identifier. The renamer checks
// this same spelling against names taken anywhere in the notebook.
export const octaveName = (name: string) => name.replace(/ʹ(\d+)$/, "__sb$1__");

const OCTAVE_UPDATES = ["++", "--", "+=", "-=", "*=", "/=", "\\=", "^=", ".*=", "./=", ".\\=", ".^=", "&=", "|="];
const OCTAVE_OPS = [...OCTAVE_UPDATES, ...OPS];

export function lex(src: string, octave = false): Tok[] {
  return lexFrom(src, octave);
}

/** where a statement starts, and, once lexed, where it ends; until: no earlier than there, with the statements after it */
interface Place { i: number; line: number; lineStart: number; until: number }

/** the tokens of src; `one`: of the statement at that place alone, never read as a command, its end then put there */
function lexFrom(src: string, octave: boolean, one?: Place): Tok[] {
  const ops = octave ? OCTAVE_OPS : OPS;
  const out: Tok[] = [];
  const n = src.length;
  let i = one?.i ?? 0, line = one?.line ?? 1, lineStart = one?.lineStart ?? 0;
  let sp = false;
  const stack: string[] = []; // open brackets
  let stmtStart = !one;
  let argBlock = false; // inside an arguments block (no command syntax: `a double`)
  let cont = false; // a continuation since the last token
  let clears: boolean | undefined; // (mayClear, when first asked)
  const col = () => i - lineStart + 1;
  const push = (t: TokT, v: string, L: number, C: number, extra: Partial<Tok> = {}) => {
    out.push({ t, v, line: L, col: C, sp, ...extra });
    sp = false;
    stmtStart = false;
    cont = false;
  };
  const prevValue = () => {
    const p = out[out.length - 1];
    if (!p) return false;
    if (p.t === "num" || p.t === "str" || p.t === "dqstr" || p.t === "id") return true;
    if (p.t === "kw") return p.v === "end";
    if (p.t === "op" && p.v === ")") {
      // (an anonymous function's parameter list is no value: the quote in f = @(x) 'text' starts a text)
      let k = out.length - 2;
      while (k >= 0 && (out[k].t === "id" || (out[k].t === "op" && (out[k].v === "," || out[k].v === "~")))) k--;
      return !(k >= 1 && out[k].t === "op" && out[k].v === "(" && out[k - 1].t === "op" && out[k - 1].v === "@");
    }
    if (p.t === "op") return p.v === "]" || p.v === "}" || (octave && (p.v === "++" || p.v === "--")) || p.v === "'" || p.v === ".'";
    return false;
  };
  const top = () => stack[stack.length - 1];
  const inMatrix = () => top() === "[" || top() === "{";
  const lineOnly = (s: string, at: number) => {
    // `%{` or `%}` alone on its line (block comments)
    let a = at;
    while (a > 0 && (src[a - 1] === " " || src[a - 1] === "\t")) a--;
    if (a > 0 && src[a - 1] !== "\n") return false;
    let b = at + s.length;
    while (b < n && (src[b] === " " || src[b] === "\t" || src[b] === "\r")) b++;
    return b >= n || src[b] === "\n";
  };
  const newline = () => {
    i++;
    line++;
    lineStart = i;
  };
  /** the words of the command `name` from k on, into args; where they end */
  const commandWords = (k: number, args: string[], name: string, L: number, C: number): number => {
    let a = k;
    let depth = 0; // (unquoted brackets open in the words)
    while (a < n && src[a] !== "\n" && src[a] !== ";" && src[a] !== "," && src[a] !== "%" && !(octave && src[a] === "#")) {
      if (src[a] === " " || src[a] === "\t" || src[a] === "\r" || src[a] === "\f") { a++; continue; }
      // (a no-break space or another of \s ends a word below and is none of MATLAB's spaces)
      if (/\s/.test(src[a])) throw new MatlabSyntaxError(`invalid character '${src[a]}'`, L, C);
      if (src.startsWith("...", a))
        throw new MatlabSyntaxError(`'...' after a command's words (${name} ...) is not supported; use function syntax, e.g. ${name}('...')`, L, C);
      let word = "";
      while (a < n && !/[\s;,%]/.test(src[a]) && !(octave && src[a] === "#")) {
        if ("([{".includes(src[a])) depth++;
        else if (")]}".includes(src[a]) && depth > 0) depth--;
        if (src[a] === "'" || (octave && src[a] === '"')) {
          const quote = src[a++];
          while (a < n && src[a] !== "\n") {
            if (quote === '"' && src[a] === "\\" && a + 1 < n) {
              if (src[a + 1] === "\n") { line++; lineStart = a + 2; }
              word += src[a++] + src[a++];
              continue;
            }
            if (src[a] === quote) {
              if (src[a + 1] === quote) { word += quote; a += 2; continue; }
              break;
            }
            word += src[a++];
          }
          if (a >= n || src[a] === "\n") throw new MatlabSyntaxError("unterminated character vector", L, C);
          a++;
        } else word += src[a++];
      }
      args.push(word);
    }
    // (a comma or semicolon inside a word's brackets, `clear -regexp a{0,31}`: whether it
    // ends the command is not settled here, so refused rather than split)
    if (depth > 0 && (src[a] === "," || src[a] === ";"))
      throw new MatlabSyntaxError(`a '${src[a]}' inside brackets in command syntax (${name} ...) is not supported; use function syntax, e.g. ${name}('...')`, L, C);
    return a;
  };
  while (i < n) {
    const c = src[i];
    if (one && i >= one.until && out.length && !stack.length && (c === "\n" || c === ";" || c === ",")) break;
    if (c === " " || c === "\t" || c === "\r" || c === "\f") { i++; sp = true; continue; }
    if (c === "." && src.startsWith("...", i)) {
      // continuation: the rest of the line is a comment, the newline is space
      while (i < n && src[i] !== "\n") i++;
      if (i < n) newline();
      sp = true;
      cont = true;
      continue;
    }
    if ((c === "%" || c === "#") && (src[i + 1] === "{") && lineOnly(c + "{", i)) {
      // block comment, nested
      let depth = 0;
      while (i < n) {
        const e = src.indexOf("\n", i);
        const ln = src.slice(i, e < 0 ? n : e).trim();
        if (ln === "%{" || ln === "#{") depth++;
        else if (ln === "%}" || ln === "#}") depth--;
        i = e < 0 ? n : e;
        if (depth === 0) break;
        if (i < n) newline();
      }
      continue;
    }
    if (c === "%" || c === "#") {
      if (/^%#jit(?![\w-])/.test(src.slice(i, i + 7)) && out.length) out[out.length - 1].jit = true;
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    const L = line, C = col();
    if (c === "\n") {
      if (top() === "(") { newline(); sp = true; continue; }
      const p = out[out.length - 1];
      if (!(p && p.t === "nl")) push("nl", "\n", L, C);
      newline();
      if (!stack.length) stmtStart = true;
      sp = true;
      continue;
    }
    if (c === "'") {
      const transpose = prevValue() && (!sp || !inMatrix());
      if (transpose) { push("op", "'", L, C); i++; continue; }
      let j = i + 1, s = "";
      while (true) {
        if (j >= n || src[j] === "\n") throw new MatlabSyntaxError("unterminated character vector", L, C);
        if (src[j] === "'") {
          if (src[j + 1] === "'") { s += "'"; j += 2; continue; }
          break;
        }
        s += src[j++];
      }
      i = j + 1;
      push("str", s, L, C);
      continue;
    }
    if (c === '"') {
      let j = i + 1, s = "";
      while (true) {
        if (j >= n || src[j] === "\n") throw new MatlabSyntaxError("unterminated string", L, C);
        if (octave && src[j] === "\\" && j + 1 < n) {
          if (src[j + 1] === "\n") { line++; lineStart = j + 2; }
          s += src[j++] + src[j++];
          continue;
        }
        if (src[j] === '"') {
          if (src[j + 1] === '"') { s += '"'; j += 2; continue; }
          break;
        }
        s += src[j++];
      }
      i = j + 1;
      push("dqstr", s, L, C);
      continue;
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      let j = i;
      // 0x87, 0b1011, with a type suffix (0x87u32, 0b1s8): integers (R2019b)
      const radix = c === "0" ? ({ x: 16, X: 16, b: 2, B: 2 } as Record<string, number>)[src[i + 1]] : undefined;
      if (radix && (radix === 16 ? /[0-9a-fA-F]/ : /[01]/).test(src[i + 2] ?? "")) {
        j = i + 2;
        while (j < n && (radix === 16 ? /[0-9a-fA-F]/ : /[01]/).test(src[j])) j++;
        const digits = src.slice(i + 2, j);
        const m = /^(u8|u16|u32|u64|s8|s16|s32|s64)(?![A-Za-z0-9_])/.exec(src.slice(j));
        const suffix = m ? m[1] : "";
        if (m) j += suffix.length;
        push("num", `int:${radix}:${digits}:${suffix}`, L, C);
        i = j;
        continue;
      }
      while (j < n && /[0-9]/.test(src[j])) j++;
      // 1.5, 1. (but 1.* 1./ 1.^ 1.' 1... are the number 1 and an operator)
      if (src[j] === "." && !/[*/\\^'.]/.test(src[j + 1] ?? "")) {
        j++;
        while (j < n && /[0-9]/.test(src[j])) j++;
      }
      if (/[eEdD]/.test(src[j] ?? "") && (/[0-9]/.test(src[j + 1] ?? "") || (/[+-]/.test(src[j + 1] ?? "") && /[0-9]/.test(src[j + 2] ?? "")))) {
        j += 2;
        while (j < n && /[0-9]/.test(src[j])) j++;
      }
      let v = src.slice(i, j).replace(/[dD]/, "e");
      if (/[ij]/.test(src[j] ?? "") && !/[A-Za-z0-9_]/.test(src[j + 1] ?? "")) {
        v += "i";
        j++;
      }
      push("num", v, L, C);
      i = j;
      continue;
    }
    if (/[A-Za-z]/.test(c) || (octave && c === "_")) {
      let j = i;
      while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
      // (a reactive notebook's page-order scoping names a later definition of x xʹ2, U+02B9 and digits, a suffix no
      // MATLAB name can have: src/rename-matlab.ts; the runtime shows it as x, lib/_matlab.py _written)
      if (src[j] === "ʹ" && /[0-9]/.test(src[j + 1] ?? "")) {
        j++;
        while (j < n && /[0-9]/.test(src[j])) j++;
      }
      const w = src.slice(i, j);
      // (a field named by a keyword, as whos' global and persistent are: s.global)
      const field = src[i - 1] === "." && /[\w)}\]]/.test(src[i - 2] ?? "") && out.at(-1)?.t === "op" && out.at(-1)?.v === ".";
      if (!field && (KEYWORDS.has(w) || (octave && (w === "do" || w === "until")))) {
        if (w === "end" && argBlock && stmtStart) argBlock = false;
        push("kw", OCTAVE_ENDS.has(w) ? "end" : w, L, C);
        i = j;
        continue;
      }
      if (w === "arguments" && stmtStart && /^[ \t]*(\(|\r?\n|%|$)/.test(src.slice(j, j + 200))) {
        argBlock = true;
        push("id", w, L, C);
        i = j;
        continue;
      }
      // command syntax: `format long`, `hold on`, `disp hello`, `save f -ascii`
      if (stmtStart && !argBlock && !stack.length && (src[j] === " " || src[j] === "\t")) {
        let k = j;
        while (src[k] === " " || src[k] === "\t") k++;
        const d = src[k] ?? "";
        // (`x abc`, `x 1`, `x 'abc'` and `x "abc"` cannot be expressions; MATLAB keeps double quotes in the words)
        let operand = false; // (a command by its spaces alone, `ls ./q`: with a variable ls it is ls./q)
        const isCmd = /[A-Za-z0-9'"]/.test(d) || (d === "-" && /[A-Za-z]/.test(src[k + 1] ?? "") && DASH_COMMANDS.has(w) && !PATH_COMMANDS.has(w))
          || (operand = pathOperand(src, k, w) && ((clears ??= mayClear(src)) || !madeVariable(out, w)))
          || (d === "+" && w === "format" && /^\+[ \t]*(\r?\n|[;,%]|$)/.test(src.slice(k, k + 200)));
        if (isCmd) {
          // (with a variable of the name the line is the statement its text is, if it is one)
          let commandError: string | undefined, alt: Tok[] | undefined, altError: MatlabSyntaxError | undefined;
          let place: Place = { i, line, lineStart, until: 0 };
          const asStatements = (until: number) => {
            place = { i, line, lineStart, until };
            alt = lexFrom(src, octave, place);
            const [first] = new Parser(alt, octave ? new Set() : undefined).statements();
            if (first.k === "assign") commandError = `${w} is no variable here, so this line assigns nothing: write ${w}.name = value without a space before the dot`;
          };
          const orNot = (f: () => void) => {
            try {
              f();
            } catch (e) {
              if (!(e instanceof MatlabSyntaxError)) throw e;
              alt = undefined;
              altError = e;
            }
          };
          if (operand) orNot(() => asStatements(0));
          const args: string[] = [];
          let a = k;
          try {
            a = commandWords(k, args, w, L, C);
          } catch (e) {
            // (dir *[1, 2 and dir *2 ... go on in the next line)
            if (altError?.atEnd) throw altError;
            if (!alt || !(e instanceof MatlabSyntaxError)) throw e;
            commandError ??= e.message;
          }
          if (alt && commandError === undefined) {
            let e = a;
            if (src[e] === "%" || (octave && src[e] === "#")) while (e < n && src[e] !== "\n") e++;
            if (place.i > e) commandError = `this line is a command where ${w} is no variable, and the lines after it are not its words; use function syntax, e.g. ${w}('...')`;
            // (dir *x'; y = z' is one quoted word of the command, and two statements)
            else if (place.i < e) orNot(() => { asStatements(e); if (place.i !== e) alt = undefined; });
          }
          if (alt) {
            push("cmd", w, L, C, { args, operand, alt, ...(commandError === undefined ? {} : { err: commandError }) });
            ({ i, line, lineStart } = place);
            cont = !!alt[alt.length - 1].cont;
            continue;
          }
          push("cmd", w, L, C, operand ? { args, operand } : { args });
          i = a;
          continue;
        }
      }
      push("id", w, L, C);
      i = j;
      continue;
    }
    if (c === "!" && stmtStart && !octave && !argBlock && !stack.length)
      throw new MatlabSyntaxError("'!' at the start of a statement gives the line to the operating system, which is not supported in Sagebrush", L, C);
    let op = ops.find((o) => src.startsWith(o, i));
    if (!op) throw new MatlabSyntaxError(`invalid character '${c}'`, L, C);
    if (op === "!=") op = "~=";
    else if (op === "!") op = "~";
    if (op === "(" || op === "[" || op === "{") stack.push(op);
    else if (op === ")" || op === "]" || op === "}") stack.pop();
    const startOfStmt = (op === ";" || op === ",") && !stack.length;
    push("op", op, L, C);
    if (startOfStmt) stmtStart = true;
    i += op === "~=" && src[i] === "!" ? 2 : op === "~" && src[i] === "!" ? 1 : op.length;
  }
  if (one) Object.assign(one, { i, line, lineStart });
  out.push({ t: "eof", v: "", line, col: col(), sp, ...(cont ? { cont: true } : {}) });
  return out;
}

// ------------------------------------------------------------------ syntax tree

// what `end` in an index refers to (cur: the argument being parsed; fn: its base is a name that
// may be a function, known only when the code runs)
interface Frame { code: string; n: number; cur: number; fn?: boolean; used?: boolean; lists?: (string | null)[]; at?: number; asked?: number }
// (used: an end refers to it, so a computed base is made once, into a temporary, and the
// index and its ends read that one value; lists, at, asked: Emitter.argList's and endAt's, for an index with
// comma-separated lists among its arguments: the temporary each list is kept in, the argument being emitted, and the
// first argument with an end that counts them)

type BinExpr = { k: "bin"; op: string; l: Expr; r: Expr };
// (a chain of more operators than this is emitted flat: Emitter.binExpr)
const CHAIN_FLAT = 32;

export type Expr =
  | { k: "num"; v: string }
  | { k: "str"; v: string; dq: boolean; kw?: boolean } // (kw: the name in obj.f(name=value))
  | { k: "id"; name: string; line: number; col: number; token?: Tok }
  // (outer: the enclosing indexes, innermost first, each with the argument end is in: an
  // end inside a function call's arguments is the enclosing indexed variable's, as in MATLAB)
  | { k: "end"; frame: Frame; pos: number; outer: { frame: Frame; pos: number }[] }
  | { k: "colon" } // a bare `:` index
  | BinExpr
  | { k: "un"; op: string; e: Expr }
  | { k: "post"; op: string; e: Expr } // ' and .'
  | { k: "range"; a: Expr; step: Expr | null; b: Expr }
  | { k: "index"; e: Expr; brace: boolean; args: Expr[]; frame: Frame }
  | { k: "field"; e: Expr; name: string }
  | { k: "dynfield"; e: Expr; name: Expr }
  | { k: "matrix"; rows: Expr[][]; cell: boolean }
  | { k: "anon"; params: string[]; body: Expr }
  | { k: "handle"; name: string };

export interface LValue { name: string; path: Expr[]; line: number; col: number } // path: index/field nodes, outermost last; e chains through them
export type Stmt = { line: number; col: number } & (
  | { k: "expr"; e: Expr; print: boolean }
  | { k: "assign"; lhs: (LValue | null)[]; rhs: Expr; print: boolean; multi: boolean }
  | { k: "if"; clauses: [Expr, Stmt[]][]; els: Stmt[] | null }
  | { k: "for"; v: string; e: Expr; body: Stmt[] }
  | { k: "while"; cond: Expr; body: Stmt[] }
  | { k: "switch"; e: Expr; cases: [Expr, Stmt[]][]; otherwise: Stmt[] | null }
  | { k: "try"; body: Stmt[]; id: string | null; handler: Stmt[] }
  | { k: "break" } | { k: "continue" } | { k: "return" }
  | { k: "global"; names: string[] }
  | { k: "persistent"; names: string[] }
  | { k: "cmd"; name: string; args: string[]; print: boolean; operand?: boolean; alt?: Stmt[]; err?: string }
);

// (nested: the functions defined in its body, in a file whose functions end with `end`; jit: marked %#jit)
export interface FuncDef { name: string; params: string[]; outs: string[]; body: Stmt[]; line: number; args: ArgEntry[]; outArgs?: ArgEntry[]; nested?: FuncDef[]; jit?: boolean }

/** an entry of an `arguments` block: x (1,:) double {mustBeNumeric} = 0, or opts.Name ... */
/** a classdef file: the class's definition, and the local functions after it */
interface ClassProp { name: string; dflt: Expr | null; attrs: Record<string, string>; validated: boolean; line: number; col: number }
interface ClassMethod { f: FuncDef; attrs: Record<string, string>; col: number }
interface ClassSig { name: string; attrs: Record<string, string>; line: number; col: number }
interface ClassDefAst {
  name: string; attrs: Record<string, string>; supers: string[]; line: number;
  props: ClassProp[]; methods: ClassMethod[]; sigs: ClassSig[]; locals: FuncDef[];
  events: { name: string; attrs: Record<string, string> }[];
  enums: { name: string; args: Expr[]; attrs: Record<string, string>; line: number }[];
  // (what the class uses that Sagebrush doesn't do yet, refused when the class loads: get./set.)
  later: { what: string; line: number }[];
}
interface ArgEntry { name: string; field: string | null; dims: (number | null)[] | null; cls: string | null; validators: Expr[]; dflt: Expr | null; line: number }

// ------------------------------------------------------------------ parser

// How deeply the parser may nest (brackets, parentheses, calls, unary operators, and statement blocks, each level of
// either counted once): past it, the program is MATLAB's syntax error, raised long before the host's stack or the
// generated Python's limits are reached (measured: test/matlab-deep-input.test.ts).
export const MAX_NESTING = 100;
export const NESTING_MESSAGE = "this code is nested too deeply";
// How many operators one chain may have (a + b - c ..., at one precedence): longer, the program is MATLAB's syntax
// error.  The engine's compiler uses stack in proportion to a statement's length (measured: a chain of about 23,000
// steps compiles with Node's default stack, 8,300 with 400 KB, 4,500 with 250 KB), so the bound holds with 250 KB.
export const MAX_CHAIN = 4000;
export const CHAIN_MESSAGE = "this expression is too long";

class Parser {
  private i = 0;
  private nest = 0; // the parser's current nesting (MAX_NESTING)
  private mat: boolean[] = []; // innermost bracket: true for [ ] and { } (whitespace separates elements)
  private frames: Frame[] = []; // enclosing indexes (`end`)
  functions: FuncDef[] = [];
  private sawFunction = false;

  constructor(private toks: Tok[], private octaveUpdates?: Set<string>) {}

  peek(k = 0) { return this.toks[Math.min(this.i + k, this.toks.length - 1)]; }
  at(v: string, k = 0) { const t = this.peek(k); return (t.t === "op" || t.t === "kw") && t.v === v; }
  next() { return this.toks[this.i++]; }
  eat(v: string) { if (this.at(v)) { this.i++; return true; } return false; }
  expect(v: string) {
    if (!this.at(v)) { const t = this.peek(); this.fail(`expected '${v}' but found ${desc(t)}`); }
    return this.next();
  }
  fail(msg: string, t = this.peek()): never { throw new MatlabSyntaxError(msg, t.line, t.col, t.t === "eof"); }
  ident() {
    const t = this.next();
    if (t.t !== "id") this.fail(`expected a name but found ${desc(t)}`, t);
    return t.v;
  }
  inMatrix() { return this.mat.length > 0 && this.mat[this.mat.length - 1]; }
  sep() { return this.at(",") || this.at(";") || this.peek().t === "nl"; }
  skipSeps() { while (this.sep()) this.next(); }

  // -------- statements
  /** the file's statements, its functions in this.functions; `ended`: as a file whose functions end with `end` */
  private programIn(ended: boolean): Stmt[] {
    const stmts: Stmt[] = [];
    while (true) {
      this.skipSeps();
      const t = this.peek();
      if (t.t === "eof") return stmts;
      if (this.at("function")) { this.sawFunction = true; this.functions.push(this.funcDef(ended)); continue; }
      const start = this.i;
      stmts.push(...this.statementAndSep());
      // A function's own updates stay in its workspace.
      if (this.octaveUpdates) for (let j = start; j < this.i; j++) {
        for (const t of [this.toks[j], ...(this.toks[j].alt ?? [])]) if (t.update) this.octaveUpdates.add(t.v);
      }
    }
  }

  /** a file's statements, its functions in this.functions: first read as a file whose functions end with `end`, where
   * a function in a function's body is nested in it; failing that, as a file whose functions don't, where each
   * `function` begins the next one (MATLAB's two forms, which one file can't mix) */
  program(): Stmt[] {
    const start = this.i;
    this.sawFunction = false;
    try {
      return this.programIn(true);
    } catch (e) {
      if (!(e instanceof MatlabSyntaxError) || !this.sawFunction) throw e;
      this.i = start;
      this.nest = 0;
      this.mat = [];
      this.frames = [];
      this.functions = [];
      return this.programIn(false);
    }
  }

  /** statements until one of `ends` (keywords), not consuming it */
  /** one more level of the shared nesting budget (MAX_NESTING): every construct that nests the parse tree charges it,
   * brackets, blocks and calls through deeper(), and runs of signs, postfix operators and ^ one level per operator,
   * given back by release() once the construct is built, so mixed constructs add up as the tree's depth does */
  charge() { if (++this.nest > MAX_NESTING) { this.nest = 0; this.fail(NESTING_MESSAGE); } }
  release(n: number) { this.nest -= n; }

  /** the nth operator of a chain (MAX_CHAIN) */
  chain(n: number) { if (n >= MAX_CHAIN) this.fail(CHAIN_MESSAGE); }

  /** run f one nesting level deeper (MAX_NESTING) */
  deeper<T>(f: () => T): T {
    if (++this.nest > MAX_NESTING) { this.nest = 0; this.fail(NESTING_MESSAGE); }
    try {
      return f();
    } finally {
      this.nest--;
    }
  }

  block(ends: string[]): Stmt[] {
    return this.deeper(() => this.blockBody(ends));
  }

  private blockBody(ends: string[]): Stmt[] {
    const out: Stmt[] = [];
    while (true) {
      this.skipSeps();
      const t = this.peek();
      if (t.t === "eof") this.fail(`expected '${ends.includes("end") ? "end" : ends[0]}' but found end of input`);
      if (t.t === "kw" && ends.includes(t.v)) return out;
      if (this.at("function")) this.fail("a function cannot be defined here");
      out.push(...this.statementAndSep());
    }
  }

  statementAndSep(): Stmt[] {
    const s = this.statement();
    // the separator: ';' suppresses printing
    if (this.at(";")) {
      this.next();
      if ("print" in s) (s as any).print = false;
    } else if (this.at(",") || this.peek().t === "nl") this.next();
    else if (this.peek().t !== "eof" && !this.endsBlock()) this.fail(`unexpected ${desc(this.peek())}`);
    return [s];
  }

  endsBlock() {
    const t = this.peek();
    return t.t === "kw" && ["end", "else", "elseif", "case", "otherwise", "catch", "function"].includes(t.v);
  }

  /** the statements the tokens are, no function among them */
  statements(): Stmt[] {
    const out: Stmt[] = [];
    for (this.skipSeps(); this.peek().t !== "eof"; this.skipSeps()) out.push(...this.statementAndSep());
    return out;
  }

  /** another reading of a statement here, from its own tokens */
  private reread(toks: Tok[]): Stmt[] {
    const p = new Parser(toks, this.octaveUpdates);
    p.nest = this.nest;
    return p.statements();
  }

  statement(): Stmt {
    const t = this.peek();
    const pos = { line: t.line, col: t.col };
    if (t.t === "cmd") { this.next(); return { ...pos, k: "cmd", name: t.v, args: t.args!, print: true, operand: t.operand, err: t.err, alt: t.alt && this.reread(t.alt) }; }
    if (t.t === "kw") {
      switch (t.v) {
        case "if": return { ...pos, ...this.ifStmt() };
        case "for": case "parfor": return { ...pos, ...this.forStmt() };
        case "do": {
          // Analysis only. Visit the body and the terminating condition.
          this.next();
          const body = this.block(["until"]);
          this.expect("until");
          return { ...pos, k: "while", cond: this.expr(), body };
        }
        case "while": {
          this.next();
          const cond = this.expr();
          const body = this.block(["end"]);
          this.expect("end");
          return { ...pos, k: "while", cond, body };
        }
        case "switch": return { ...pos, ...this.switchStmt() };
        case "try": {
          this.next();
          if (this.at(",")) this.next();
          const body = this.block(["catch", "end"]);
          let id: string | null = null, handler: Stmt[] = [];
          if (this.eat("catch")) {
            // `catch err` names the exception (on the catch line)
            const c = this.peek();
            if (c.t === "id" && c.line === this.toks[this.i - 1].line) {
              const after = this.peek(1);
              if (after.t === "nl" || after.t === "eof" || (after.t === "op" && (after.v === ";" || after.v === ","))) { id = c.v; this.next(); }
            }
            handler = this.block(["end"]);
          }
          this.expect("end");
          return { ...pos, k: "try", body, id, handler };
        }
        case "break": this.next(); return { ...pos, k: "break" };
        case "continue": this.next(); return { ...pos, k: "continue" };
        case "return": this.next(); return { ...pos, k: "return" };
        case "global": case "persistent": {
          this.next();
          const names: string[] = [];
          while (this.peek().t === "id") names.push(this.next().v);
          return { ...pos, k: t.v as "global", names };
        }
      }
      this.fail(`unexpected '${t.v}'`);
    }
    // [a, b] = f(...)
    if (this.at("[")) {
      const save = this.i;
      const lhs = this.tryMultiLhs();
      if (lhs) {
        const rhs = this.expr();
        return { ...pos, k: "assign", lhs, rhs, print: true, multi: true };
      }
      this.i = save;
    }
    const e = this.expr(false);
    if (this.at("=")) {
      this.next();
      const lv = this.lvalue(e);
      const rhs = this.expr();
      return { ...pos, k: "assign", lhs: [lv], rhs, print: true, multi: false };
    }
    return { ...pos, k: "expr", e, print: true };
  }

  tryMultiLhs(): (LValue | null)[] | null {
    // find the matching ']' and an '=' (not '==') after it
    let depth = 0, j = this.i;
    for (; j < this.toks.length; j++) {
      const t = this.toks[j];
      if (t.t === "eof") return null;
      if (t.t === "op" && (t.v === "[" || t.v === "(" || t.v === "{")) depth++;
      if (t.t === "op" && (t.v === "]" || t.v === ")" || t.v === "}")) { depth--; if (depth === 0) break; }
      if (t.t === "nl" && depth <= 1) return null;
    }
    const after = this.toks[j + 1];
    if (!after || !(after.t === "op" && after.v === "=")) return null;
    this.next(); // [
    this.mat.push(true);
    const out: (LValue | null)[] = [];
    try {
      while (!this.at("]")) {
        if (this.eat(",")) continue;
        if (this.at("~") && (this.at(",", 1) || this.at("]", 1) || this.peek(1).sp)) { this.next(); out.push(null); continue; }
        const e = this.postfixExpr();
        out.push(this.lvalue(e));
      }
    } finally {
      this.mat.pop();
    }
    this.expect("]");
    this.expect("=");
    return out;
  }

  lvalue(e: Expr, update = false): LValue {
    const path: Expr[] = [];
    let cur = e;
    while (cur.k === "index" || cur.k === "field" || cur.k === "dynfield") {
      path.unshift(cur);
      cur = cur.e;
    }
    if (cur.k !== "id") this.fail("invalid assignment target");
    // Octave updates read the entire expression, but only write its base.
    // Leave updates in anonymous functions to Octave to diagnose.
    if (update && !this.anonymous && cur.token) cur.token.update = true;
    return { name: cur.name, path, line: cur.line, col: cur.col };
  }

  ifStmt(): Stmt {
    this.expect("if");
    const clauses: [Expr, Stmt[]][] = [];
    let cond = this.expr();
    clauses.push([cond, this.block(["elseif", "else", "end"])]);
    let els: Stmt[] | null = null;
    while (true) {
      if (this.eat("elseif")) {
        cond = this.expr();
        clauses.push([cond, this.block(["elseif", "else", "end"])]);
      } else if (this.eat("else")) {
        els = this.block(["end"]);
      } else break;
    }
    this.expect("end");
    return { k: "if", clauses, els } as any;
  }

  forStmt(): Stmt {
    const par = this.next().v === "parfor";
    const paren = this.eat("(");
    if (paren) this.mat.push(false);
    const v = this.ident();
    this.expect("=");
    const e = this.expr();
    if (par && paren && this.eat(",")) this.expr(); // parfor (i = 1:n, M)
    if (paren) { this.mat.pop(); this.expect(")"); }
    const body = this.block(["end"]);
    this.expect("end");
    return { k: "for", v, e, body } as any;
  }

  switchStmt(): Stmt {
    this.expect("switch");
    const e = this.expr();
    this.skipSeps();
    const cases: [Expr, Stmt[]][] = [];
    let otherwise: Stmt[] | null = null;
    while (true) {
      if (this.eat("case")) {
        const v = this.expr();
        cases.push([v, this.block(["case", "otherwise", "end"])]);
      } else if (this.eat("otherwise")) {
        otherwise = this.block(["case", "otherwise", "end"]);
      } else break;
    }
    this.expect("end");
    return { k: "switch", e, cases, otherwise } as any;
  }

  /** a function; `ended`: it ends with `end`, and a function in its body is nested in it */
  funcDef(ended = false): FuncDef {
    const ft = this.expect("function");
    let outs: string[] = [];
    let name: string;
    if (this.at("[")) {
      this.next();
      while (!this.at("]")) {
        if (this.eat(",")) continue;
        outs.push(this.ident());
      }
      this.next();
      this.expect("=");
      name = this.definedName();
    } else {
      name = this.ident();
      if (this.eat("=")) {
        outs = [name];
        name = this.definedName();
      }
    }
    // (a property accessor's name: get.x)
    while (this.at(".") && this.peek(1).t === "id") { this.next(); name += "_" + this.next().v; }
    const params: string[] = [];
    if (this.eat("(")) {
      while (!this.at(")")) {
        if (this.eat(",")) continue;
        if (this.eat("~")) { params.push("~"); continue; }
        params.push(this.ident());
      }
      this.next();
    }
    // (%#jit on the function's line, or among the comments before its first statement)
    let jit = !!this.peek(-1).jit;
    for (let k = 0; ["nl", "op"].includes(this.peek(k).t) && ["\n", ";", ","].includes(this.peek(k).v); k++) jit ||= !!this.peek(k).jit;
    const body: Stmt[] = [];
    const args: ArgEntry[] = [];
    const outArgs: ArgEntry[] = [];
    const nested: FuncDef[] = [];
    while (true) {
      this.skipSeps();
      const t = this.peek();
      if (t.t === "eof") {
        if (ended) this.fail("expected 'end' but found end of input");
        break;
      }
      if (this.at("function")) {
        if (!ended) break; // the next function (files without `end`)
        nested.push(this.deeper(() => this.funcDef(true)));
        continue;
      }
      if (this.at("end")) { this.next(); break; }
      if (!body.length && !nested.length && this.atArgumentsBlock()) { this.argumentsBlock(args, outArgs, outs); continue; }
      body.push(...this.statementAndSep());
    }
    const f: FuncDef = { name, params, outs, body, line: ft.line, args };
    if (outArgs.length) f.outArgs = outArgs;
    if (nested.length) f.nested = nested;
    if (jit) f.jit = true;
    return f;
  }

  /** the name of a function being defined; a class's method may be called end, what `end` in an index of its objects is */
  private definedName(): string {
    if (this.at("end") && this.peek(1).t === "op" && this.peek(1).v === "(") return this.next().v;
    return this.ident();
  }

  /** whether the file starts with classdef (after blank lines and comments) */
  atClassdef(): boolean {
    let k = 0;
    while (this.peek(k).t === "nl" || (this.peek(k).t === "op" && (this.peek(k).v === ";" || this.peek(k).v === ","))) k++;
    const t = this.peek(k);
    return (t.t === "id" || t.t === "cmd") && t.v === "classdef";
  }

  /** a block's or the class's attributes, (Name = value, Name, ~Name): their values as written ("true" for a bare
   * name, "false" for ~Name), by name */
  attrList(): Record<string, string> {
    const out: Record<string, string> = {};
    if (!this.at("(")) return out;
    this.next();
    while (!this.at(")")) {
      if (this.eat(",")) continue;
      const neg = this.eat("~") || this.eat("!");
      const name = this.ident();
      if (this.eat("=")) {
        const parts: string[] = [];
        let depth = 0;
        while (true) {
          const t = this.peek();
          if (t.t === "eof" || t.t === "nl") this.fail("expected ')' to close the attributes");
          if (depth === 0 && t.t === "op" && (t.v === "," || t.v === ")")) break;
          if (t.t === "op" && (t.v === "(" || t.v === "{" || t.v === "[")) depth++;
          if (t.t === "op" && (t.v === ")" || t.v === "}" || t.v === "]")) depth--;
          parts.push(t.t === "str" ? `'${t.v}'` : t.v);
          this.next();
        }
        out[name] = parts.join("");
      } else out[name] = neg ? "false" : "true";
    }
    this.next();
    return out;
  }

  /** a dotted name, a.b.c */
  dottedName(): string {
    let n = this.ident();
    while (this.at(".") && this.peek(1).t === "id") { this.next(); n += "." + this.next().v; }
    return n;
  }

  /** a classdef file: the class, then its local functions */
  classFile(): ClassDefAst {
    this.skipSeps();
    const head = this.peek();
    let name: string, attrs: Record<string, string> = {}, supers: string[] = [];
    if (head.t === "cmd") {
      // (classdef Name, or classdef Name < A & B, lexed as a command)
      this.next();
      const m = /^\s*([A-Za-z]\w*)\s*(?:<\s*(.+?))?\s*$/.exec(head.args!.join(" "));
      if (!m) this.fail("expected the class's name after classdef", head);
      name = m[1];
      if (m[2]) supers = m[2].split("&").map((x) => x.trim());
      if (supers.some((x) => !/^[A-Za-z]\w*(\.[A-Za-z]\w*)*$/.test(x))) this.fail("expected superclass names after '<'", head);
    } else {
      this.next();
      attrs = this.attrList();
      name = this.ident();
      if (this.eat("<")) {
        supers.push(this.dottedName());
        while (this.eat("&")) supers.push(this.dottedName());
      }
    }
    const cd: ClassDefAst = { name, attrs, supers, line: head.line, props: [], methods: [], sigs: [], locals: [], events: [], enums: [], later: [] };
    while (true) {
      this.skipSeps();
      const t = this.peek();
      if (t.t === "eof") this.fail("expected 'end' to close the classdef");
      if (this.at("end")) { this.next(); break; }
      const blk = t.t === "id" || t.t === "cmd" ? t.v : "";
      if (blk === "properties") { this.next(); this.propertiesBlock(cd, this.attrList()); continue; }
      if (blk === "methods") { this.next(); this.methodsBlock(cd, this.attrList()); continue; }
      if (blk === "events" || blk === "enumeration") {
        this.next();
        this.namesBlock(cd, blk, this.attrList());
        continue;
      }
      this.fail(`expected properties, methods, events or enumeration in a classdef, but found ${desc(t)}`);
    }
    while (true) {
      this.skipSeps();
      if (this.peek().t === "eof") return cd;
      if (!this.at("function")) this.fail(`only functions may follow a classdef, but found ${desc(this.peek())}`);
      cd.locals.push(this.funcDef());
    }
  }

  propertiesBlock(cd: ClassDefAst, attrs: Record<string, string>) {
    while (true) {
      this.skipSeps();
      if (this.at("end")) { this.next(); return; }
      const t = this.peek();
      if (t.t === "eof") this.fail("expected 'end' to close the properties block");
      const name = this.ident();
      // (a size, a class or validators: property validation, kept to be refused when the class loads)
      let validated = false;
      while (this.peek().line === t.line && !this.at("=") && !this.sep() && this.peek().t !== "eof") {
        validated = true;
        if (this.at("(") || this.at("{")) {
          const close = this.at("(") ? ")" : "}";
          let depth = 0;
          do {
            if (this.at("(") || this.at("{")) depth++;
            else if (this.at(")") || this.at("}")) depth--;
            this.next();
          } while (depth > 0 && this.peek().t !== "eof" && this.peek().t !== "nl");
          void close;
        } else this.next();
      }
      const dflt = this.eat("=") ? this.expr() : null;
      cd.props.push({ name, dflt, attrs, validated, line: t.line, col: t.col });
      if (!this.at("end") && !this.sep() && this.peek().t !== "eof") this.fail(`unexpected ${desc(this.peek())}`);
    }
  }

  /** an events block's names, or an enumeration block's members, Name or Name(args), separated by commas or lines */
  namesBlock(cd: ClassDefAst, blk: "events" | "enumeration", attrs: Record<string, string>) {
    while (true) {
      this.skipSeps();
      if (this.at("end")) { this.next(); return; }
      const t = this.peek();
      if (t.t === "eof") this.fail(`expected 'end' to close the ${blk} block`);
      // (Name (args), a word and a space before a parenthesis, or a word alone on its line)
      const name = this.ident();
      if (blk === "events") cd.events.push({ name, attrs });
      else cd.enums.push({ name, args: this.eat("(") ? this.args(")", { code: "", n: 0, cur: 0 }) : [], attrs, line: t.line });
      if (!this.at("end") && !this.sep() && this.peek().t !== "eof") this.fail(`unexpected ${desc(this.peek())}`);
    }
  }

  methodsBlock(cd: ClassDefAst, attrs: Record<string, string>) {
    while (true) {
      this.skipSeps();
      const t = this.peek();
      // (end(obj, k, n) is the signature of a method called end, with no output)
      if (this.at("end") && !(this.at("(", 1) && this.peek(1).line === t.line)) { this.next(); return; }
      if (t.t === "eof") this.fail("expected 'end' to close the methods block");
      if (this.at("function")) {
        // (a property accessor, function v = get.Name(obj): stage 5's)
        let k = 1;
        while (this.peek(k).line === t.line && !(this.peek(k).t === "id" && (this.peek(k).v === "get" || this.peek(k).v === "set") && this.peek(k + 1).t === "op" && this.peek(k + 1).v === ".")) {
          if (this.peek(k).t === "op" && this.peek(k).v === "(") { k = -1; break; }
          k++;
          if (this.peek(k).t === "eof" || this.peek(k).t === "nl") { k = -1; break; }
        }
        if (k > 0 && this.peek(k).line === t.line && this.peek(k).t === "id") cd.later.push({ what: "property get and set methods", line: t.line });
        cd.methods.push({ f: this.funcDef(), attrs, col: t.col });
        continue;
      }
      // (a method's signature alone: an abstract method, or one defined in its own file of the @-folder)
      let name = "";
      const line = t.line;
      while (this.peek().line === line && !this.sep() && this.peek().t !== "eof") {
        const u = this.next();
        // (ind = end(obj, k, n): the method end, in its own file)
        if ((u.t === "id" || (u.t === "kw" && u.v === "end" && this.at("("))) && !name) name = u.v;
        if (u.t === "op" && u.v === "=") name = "";
        if (u.t === "op" && u.v === "(") {
          // (the parameters: skipped)
          while (!this.at(")") && this.peek().t !== "eof" && this.peek().t !== "nl") this.next();
          this.eat(")");
          break;
        }
      }
      if (!name) this.fail("expected a method's name", t);
      cd.sigs.push({ name, attrs, line, col: t.col });
    }
  }

  /** `arguments` (or `arguments (Input)`) starting a line: a validation block */
  atArgumentsBlock() {
    const t = this.peek(), u = this.peek(1);
    return t.t === "id" && t.v === "arguments" && (u.t === "nl" || (u.t === "op" && u.v === "(" && u.line === t.line) || (u.t === "op" && u.v === ";"));
  }

  /** an arguments block's entries, an Output block's in outArgs (Repeating is not supported) */
  argumentsBlock(out: ArgEntry[], outArgs: ArgEntry[], outs: string[]) {
    const kw = this.next();
    const attrs: string[] = [];
    if (this.eat("(")) {
      while (!this.at(")")) {
        const a = this.next();
        if (a.t === "eof") this.fail("expected ')'");
        if (a.t === "id") attrs.push(a.v);
      }
      this.next();
    }
    if (attrs.includes("Repeating")) this.fail("Repeating arguments blocks are not supported yet", kw);
    const output = attrs.includes("Output");
    if (!output && outArgs.length) this.fail("an arguments block of inputs must come before the arguments (Output) block", kw);
    while (true) {
      this.skipSeps();
      if (this.at("end")) { this.next(); return; }
      const t = this.peek();
      if (t.t === "eof") this.fail("expected 'end' to close the arguments block");
      const name = this.ident();
      const checksFrom = this.i;
      let field: string | null = null;
      if (this.at(".") && this.peek(1).t === "id") { this.next(); field = this.next().v; }
      if (output && (field !== null || !outs.includes(name))) this.fail(`'${field === null ? name : `${name}.${field}`}' in the arguments (Output) block is not an output of the function`, t);
      if (output && name === "varargout") this.fail("varargout in an arguments (Output) block is not supported yet", t);
      let dims: (number | null)[] | null = null;
      if (this.at("(") && this.peek().line === t.line) {
        this.next();
        dims = [];
        while (!this.at(")")) {
          if (this.eat(",")) continue;
          const d = this.next();
          if (d.t === "num") dims.push(Number(d.v));
          else if (d.t === "op" && d.v === ":") dims.push(null);
          else this.fail("expected a size", d);
        }
        this.next();
      }
      let cls: string | null = null;
      if (this.peek().t === "id" && this.peek().line === t.line) {
        cls = this.next().v;
        while (this.at(".") && this.peek(1).t === "id") { this.next(); cls += "." + this.next().v; }
      }
      const validators: Expr[] = [];
      if (this.at("{") && this.peek().line === t.line) {
        this.next();
        this.mat.push(false);
        try {
          while (!this.at("}")) {
            if (this.eat(",")) continue;
            validators.push(this.postfixExpr());
          }
        } finally {
          this.mat.pop();
        }
        this.next();
      }
      if (output) {
        for (let k = checksFrom; k < this.i; k++) {
          const v = this.toks[k];
          if (v.t === "id" && !(this.toks[k - 1].t === "op" && this.toks[k - 1].v === ".") && outArgs.some((a) => a.name === v.v))
            this.fail(`the validation of the output '${name}' cannot refer to the earlier output '${v.v}'`, v);
        }
      }
      let dflt: Expr | null = null;
      if (this.eat("=")) dflt = this.expr();
      if (output && dflt) this.fail("an output argument cannot have a default value", t);
      (output ? outArgs : out).push({ name, field, dims, cls, validators, dflt, line: t.line });
    }
  }

  // -------- expressions
  private anonymous = false;

  expr(nestedAssignment = true): Expr {
    return this.deeper<Expr>(() => {
      const l = this.oror();
      if (!this.octaveUpdates) return l;
      const t = this.peek();
      if (t.t !== "op") return l;
      // Inside an expression Octave also permits plain assignment.
      // Conservatively count its target as a read as well as a write.
      const assign = nestedAssignment && t.v === "=";
      if (!assign && !(t.v.endsWith("=") && OCTAVE_UPDATES.includes(t.v))) return l;
      // Right associative, including x += y += n. Only the reads go
      // through the MATLAB emitter. Octave executes the original code.
      this.next();
      this.lvalue(l, true);
      return { k: "bin", op: assign ? "+" : t.v.slice(0, -1), l, r: this.expr() };
    });
  }

  oror(): Expr {
    let l = this.andand();
    for (let n = 0; this.at("||"); n++) { this.chain(n); this.next(); l = { k: "bin", op: "||", l, r: this.andand() }; }
    return l;
  }
  andand(): Expr {
    let l = this.or();
    for (let n = 0; this.at("&&"); n++) { this.chain(n); this.next(); l = { k: "bin", op: "&&", l, r: this.or() }; }
    return l;
  }
  or(): Expr {
    let l = this.and();
    for (let n = 0; this.at("|"); n++) { this.chain(n); this.next(); l = { k: "bin", op: "|", l, r: this.and() }; }
    return l;
  }
  and(): Expr {
    let l = this.cmp();
    for (let n = 0; this.at("&"); n++) { this.chain(n); this.next(); l = { k: "bin", op: "&", l, r: this.cmp() }; }
    return l;
  }
  cmp(): Expr {
    let l = this.range();
    for (let n = 0; ["==", "~=", "<", "<=", ">", ">="].some((o) => this.at(o)); n++) {
      this.chain(n);
      const op = this.next().v;
      l = { k: "bin", op, l, r: this.range() };
    }
    return l;
  }
  range(): Expr {
    const a = this.additive();
    if (!this.at(":") || this.colonEnds(1)) return a;
    this.next();
    const b = this.additive();
    if (this.at(":") && !this.colonEnds(1)) {
      this.next();
      const c = this.additive();
      return { k: "range", a, step: b, b: c };
    }
    return { k: "range", a, step: null, b };
  }
  /** a ':' at offset k that cannot start an operand (end of an index) */
  colonEnds(k: number) {
    const t = this.peek(k);
    return t.t === "eof" || t.t === "nl" || (t.t === "op" && [")", "]", "}", ",", ";"].includes(t.v));
  }
  /** in [ ] and { }: `a -b` and `a (1)` are two elements */
  splits() {
    const t = this.peek();
    if (!this.inMatrix() || !t.sp) return false;
    if (t.t === "op" && (t.v === "+" || t.v === "-")) return !this.peek(1).sp;
    return t.t === "op" && (t.v === "(" || t.v === "{");
  }
  additive(): Expr {
    let l = this.mult();
    for (let n = 0; (this.at("+") || this.at("-")) && !this.splits(); n++) {
      this.chain(n);
      const op = this.next().v;
      l = { k: "bin", op, l, r: this.mult() };
    }
    return l;
  }
  mult(): Expr {
    let l = this.unary();
    for (let n = 0; ["*", "/", "\\", ".*", "./", ".\\"].some((o) => this.at(o)); n++) {
      this.chain(n);
      const op = this.next().v;
      l = { k: "bin", op, l, r: this.unary() };
    }
    return l;
  }
  unary(): Expr {
    // (a run of signs is a loop, each sign one level of the result, --x is -(-x), charged to the nesting budget)
    const ops: string[] = [];
    try {
      while (this.at("-") || this.at("+") || this.at("~")) {
        this.charge();
        ops.push(this.next().v);
      }
      let e = this.power();
      for (let i = ops.length - 1; i >= 0; i--) e = { k: "un", op: ops[i], e };
      return e;
    } finally {
      this.release(ops.length);
    }
  }
  power(): Expr {
    let e = this.postfixExpr();
    // (a chain of ^ and transposes is a loop, each one a level of the result, charged to the nesting budget)
    let n = 0;
    try {
      while (true) {
        if (this.at("'") || this.at(".'")) {
          this.charge();
          n++;
          e = { k: "post", op: this.next().v, e };
        } else if ((this.at("^") || this.at(".^"))) {
          this.charge();
          n++;
          const op = this.next().v;
          e = { k: "bin", op, l: e, r: this.powerOperand() };
        } else return e;
      }
    } finally {
      this.release(n);
    }
  }
  /** the exponent of a ^: unary signs, then an operand with its indexes (2^-x(1)). A quote after it transposes the
   * whole power, as ^ and ' have one precedence, from left to right: a.^2' is (a.^2)' */
  powerOperand(): Expr {
    const ops: string[] = [];
    try {
      while (this.at("-") || this.at("+") || this.at("~")) {
        this.charge();
        ops.push(this.next().v);
      }
      let e = this.postfixExpr();
      for (let i = ops.length - 1; i >= 0; i--) e = { k: "un", op: ops[i], e };
      return e;
    } finally {
      this.release(ops.length);
    }
  }

  postfixExpr(): Expr {
    const prefix = this.octaveUpdates && (this.eat("++") || this.eat("--"));
    let e = this.primary();
    // (obj@Super(args) and method@Super(obj, args), a superclass's constructor or method: an index of a name with an @,
    // which lookup knows)
    if (e.k === "id" && this.at("@") && !this.peek().sp && this.peek(1).t === "id" && !this.peek(1).sp) {
      this.next();
      const sup = this.dottedName();
      e = { ...e, name: `${e.name}@${sup}` };
      if (!this.at("(")) e = { k: "index", e, brace: false, args: [], frame: { code: "", n: 0, cur: 0 } };
    }
    // (indexes and fields after an operand are a loop, each one a level of the result, charged to the nesting budget)
    let n = 0;
    try {
    for (;; n++) {
      if (((this.at("(") || this.at("{")) && !this.splits()) || (this.at(".") && (this.peek(1).t === "id" || this.at("(", 1)))) this.charge();
      if ((this.at("(") || this.at("{")) && !this.splits()) {
        const brace = this.next().v === "{";
        const frame: Frame = { code: "", n: 0, cur: 0 };
        const args = this.args(brace ? "}" : ")", frame, e.k === "field" || e.k === "dynfield");
        e = { k: "index", e, brace, args, frame };
      } else if (this.at(".") && this.peek(1).t === "id" && !this.peek(1).sp) {
        this.next();
        e = { k: "field", e, name: this.next().v };
      } else if (this.at(".") && this.at("(", 1)) {
        this.next();
        this.next();
        this.mat.push(false);
        const saved = this.frames;
        this.frames = [];
        const name = this.expr();
        this.frames = saved;
        this.mat.pop();
        this.expect(")");
        e = { k: "dynfield", e, name };
      } else {
        // In [a ++b] the space starts the next element. Outside
        // literals a space before a postfix operator is insignificant.
        const postfix = this.octaveUpdates && !(this.inMatrix() && this.peek().sp) && (this.eat("++") || this.eat("--"));
        if (postfix) {
          this.charge();
          this.lvalue(e, true);
          continue; // The result may itself be indexed: x++(i).
        }
        if (prefix) this.lvalue(e, true);
        return e;
      }
    }
    } finally {
      this.release(n);
    }
  }

  args(close: string, frame: Frame, dotted = false): Expr[] {
    this.mat.push(false);
    this.frames.push(frame);
    const args: Expr[] = [];
    try {
      while (this.peek().t === "nl") this.next();
      if (!this.at(close)) {
        do {
          while (this.peek().t === "nl") this.next();
          frame.cur = args.length;
          if (this.at(":") && this.colonEnds(1)) { this.next(); args.push({ k: "colon" }); }
          else if (!this.octaveUpdates && close === ")" && this.peek().t === "id" && this.at("=", 1)) {
            // name=value (R2021a): the same as "name", value
            args.push({ k: "str", v: this.next().v, dq: true, kw: dotted });
            this.next();
            frame.cur = args.length;
            args.push(this.expr());
          } else args.push(this.expr());
          while (this.peek().t === "nl") this.next();
        } while (this.eat(","));
      }
    } finally {
      this.frames.pop();
      this.mat.pop();
    }
    this.expect(close);
    frame.n = args.length;
    return args;
  }

  primary(): Expr {
    const t = this.peek();
    if (t.t === "num") { this.next(); return { k: "num", v: t.v }; }
    if (t.t === "str") { this.next(); return { k: "str", v: t.v, dq: false }; }
    if (t.t === "dqstr") { this.next(); return { k: "str", v: t.v, dq: true }; }
    if (t.t === "id") { this.next(); return { k: "id", name: t.v, line: t.line, col: t.col, token: t }; }
    if (t.t === "kw" && t.v === "end" && this.frames.length) {
      this.next();
      const frame = this.frames[this.frames.length - 1];
      const outer = this.frames.slice(0, -1).reverse().map((f) => ({ frame: f, pos: f.cur }));
      frame.used = true;
      for (const o of outer) o.frame.used = true;
      return { k: "end", frame, pos: frame.cur, outer };
    }
    if (this.at("(")) {
      this.next();
      this.mat.push(false);
      const saved = this.frames;
      // (inside parentheses, `end` still refers to the enclosing index)
      try {
        const e = this.expr();
        this.frames = saved;
        this.expect(")");
        return e;
      } finally {
        this.mat.pop();
      }
    }
    if (this.at("[") || this.at("{")) return this.matrix();
    if (this.at("?") && this.peek(1).t === "id") {
      // (?Name, the class's metaclass object)
      this.next();
      const name = this.dottedName();
      return { k: "index", e: { k: "id", name: "metaclass__of", line: t.line, col: t.col, token: t }, brace: false, args: [{ k: "str", v: name, dq: false }], frame: { code: "", n: 0, cur: 0 } };
    }
    if (this.at("@")) {
      this.next();
      if (this.at("(")) {
        this.next();
        const params: string[] = [];
        while (!this.at(")")) {
          if (this.eat(",")) continue;
          if (this.eat("~")) { params.push("~"); continue; }
          params.push(this.ident());
        }
        this.next();
        this.mat.push(false);
        const saved = this.frames;
        this.frames = [];
        const outer = this.anonymous;
        this.anonymous = true;
        try {
          const body = this.expr();
          return { k: "anon", params, body };
        } finally {
          this.anonymous = outer;
          this.frames = saved;
          this.mat.pop();
        }
      }
      let name = this.ident();
      while (this.at(".") && this.peek(1).t === "id") { this.next(); name += "." + this.next().v; }
      return { k: "handle", name };
    }
    this.fail(t.t === "eof" ? "unexpected end of input" : `unexpected ${desc(t)}`);
  }


  matrix(): Expr {
    const cell = this.next().v === "{";
    const close = cell ? "}" : "]";
    this.mat.push(true);
    const rows: Expr[][] = [];
    let row: Expr[] = [];
    try {
      while (true) {
        const t = this.peek();
        if (this.at(close)) break;
        if (t.t === "eof") this.fail(`expected '${close}'`);
        if (t.t === "nl" || this.at(";")) {
          this.next();
          if (row.length) rows.push(row);
          row = [];
          continue;
        }
        if (this.eat(",")) continue;
        row.push(this.expr());
        // the next element must be separated (`[1 2]`, `[a, b]`)
        const u = this.peek();
        if (!(this.at(close) || this.at(",") || this.at(";") || u.t === "nl" || u.sp)) this.fail(`unexpected ${desc(u)}`);
      }
    } finally {
      this.mat.pop();
    }
    this.next();
    if (row.length) rows.push(row);
    return { k: "matrix", rows, cell };
  }
}

// Annotate the renamer's original tokens with the same parsed targets
// as analysis. Plain lexing (including runtime spelling changes) stays cheap.
export function markOctaveUpdates(tokens: Tok[]) {
  if (tokens.some(t => t.t === "op" && (t.v === "=" || OCTAVE_UPDATES.includes(t.v))))
    new Parser(tokens, new Set()).program();
}

const desc = (t: Tok) => (t.t === "eof" ? "end of input" : t.t === "nl" ? "end of line" : t.t === "str" ? `'${t.v}'` : `'${t.v}'`);

// ------------------------------------------------------------------ names

const PYKW = new Set(("False None True and as assert async await break class continue def del elif else except finally for from global " +
  "if import in is lambda nonlocal not or pass raise return try while with yield match case type globals locals print exec").split(" "));

/** a MATLAB name as a Python one (MATLAB names never start with _). The code emitted here names nothing of Python's own but
 * these keywords, globals and locals: any other built-in, len or isinstance, may be a variable of the program, so the
 * runtime's name for it is used (_m._n_values, _m._is_a; test/matlab-python-names.test.ts) */
export const pyName = (s: string) => (PYKW.has(s) ? "_k_" + s : s);
// (at the top level, a name in globals() is a workspace variable unless it is another language's: one engine
// session runs Sage, Python and MATLAB in one namespace, so Python's norm or a module isn't MATLAB's (lib/_matlab.py foreign))
const inWorkspace = (py: string) => `(${JSON.stringify(py)} in globals() and not _m.foreign(${py}))`;

// ------------------------------------------------------------------ emitter

interface Scope {
  fn: FuncDef | null; // null: the top level (a script, a cell)
  vars: Set<string>; // names known to be variables here
  globals: Set<string>;
  /** a persistent variable -> the function whose it is, a literal (persistKey) */
  persistents: Map<string, string>;
  caps?: Set<string>; // in an anonymous function: captured names that may be functions (_m.NOVAR)
  anon?: boolean; // an anonymous function's body: its parameters and captures are Python locals
  imports?: string[]; // a function's or a script file's import list (import ns.name, import ns.*): its names' lookups get it
  nfns?: Map<string, string>; // the nested functions this code can call, by name: their Python names
  dyn?: Set<string>; // a function whose workspace text may change (eval, callsEval): its own variables, the others in _dyn
}

/** The imports written in a function body or a script's statement list, in its control-flow blocks too (if, for,
 * while, switch, try and catch): literal `import ns.name` and `import ns.*` statements apply to that whole body, as
 * MATLAB scopes them (Codex narrow on #18631: a called script's import inside try was lost). */
function importsOf(stmts: Stmt[], fnNames: Set<string>): string[] | undefined {
  if (fnNames.has("import")) return undefined;
  const out: string[] = [];
  const walk = (list: Stmt[]) => {
    for (const s of list) {
      if (ownImport(s)) for (const w of importWords(s)!) if (!out.includes(w)) out.push(w);
      switch (s.k) {
        case "for": case "while": walk(s.body); break;
        case "if": for (const [, b] of s.clauses) walk(b); if (s.els) walk(s.els); break;
        case "switch": for (const [, b] of s.cases) walk(b); if (s.otherwise) walk(s.otherwise); break;
        case "try": walk(s.body); walk(s.handler); break;
      }
    }
  };
  walk(stmts);
  return out.length ? out : undefined;
}

/** the names an `import` statement imports (command or function syntax, literal names), else null */
function importWords(s: Stmt): string[] | null {
  if (s.k === "cmd" && s.name === "import") return s.args;
  if (s.k === "expr" && s.e.k === "index" && !s.e.brace && s.e.e.k === "id" && s.e.e.name === "import" &&
      s.e.args.every((a) => a.k === "str")) return s.e.args.map((a) => (a as Extract<Expr, { k: "str" }>).v);
  return null;
}

/** whether s is an import statement importsOf reads: its names, one or more, all valid (import alone shows the list, and
 * an invalid name is an error where it runs) */
function ownImport(s: Stmt): boolean {
  const words = importWords(s);
  return !!words && words.length > 0 && words.every((w) => /^[A-Za-z]\w*(\.[A-Za-z]\w*)*\.([A-Za-z]\w*|\*)$/.test(w));
}

/** a command as the call it is, its words character vectors */
const commandCall = (s: Extract<Stmt, { k: "cmd" }>): Expr => ({
  k: "index", e: { k: "id", name: s.name, line: s.line, col: s.col }, brace: false,
  args: s.args.map((a) => ({ k: "str", v: a, dq: false })), frame: { code: "", n: s.args.length, cur: 0 },
});

/** whether an import list names the function `name` itself (import ns.name): such an import comes before nested and
 * local functions, where import ns.* comes after them (MATLAB's function precedence order) */
const importsName = (name: string, imports?: string[]): boolean => !!imports && imports.some((i) => i.endsWith("." + name));

/** the functions that name a table's variables after the arguments (_matlab_fn.named) */
const NAMES_AFTER = new Set(["table", "array2table", "cell2table", "timetable", "synchronize", "combinations", "innerjoin", "outerjoin", "summary"]);

/** the built-ins whose first argument may be a function's name as text, which the calling code's scope resolves */
// (cellfun is not one: the few names it takes as text are the built-ins, whatever the code has of the name)
const TAKES_NAME = new Set(("feval str2func nargin nargout arrayfun structfun spfun bsxfun fzero fminbnd fminsearch integral integral2 integral3 " +
  "quad quadl quadgk quadv quad2d dblquad triplequad ode45 ode23 ode113 ode15s ode23s ode23t ode23tb eigs").split(" "));

/** the names a statement list assigns (for loops' bodies and functions) */
function assigned(stmts: Stmt[], out = new Set<string>()): Set<string> {
  for (const s of stmts) {
    switch (s.k) {
      case "assign": for (const l of s.lhs) if (l) out.add(l.name); break;
      case "for": out.add(s.v); assigned(s.body, out); break;
      case "while": assigned(s.body, out); break;
      case "if": for (const [, b] of s.clauses) assigned(b, out); if (s.els) assigned(s.els, out); break;
      case "switch": for (const [, b] of s.cases) assigned(b, out); if (s.otherwise) assigned(s.otherwise, out); break;
      case "try": assigned(s.body, out); if (s.id) out.add(s.id); assigned(s.handler, out); break;
      case "global": case "persistent": for (const n of s.names) out.add(n); break;
      case "cmd": if (s.alt) assigned(s.alt, out); break;
      case "expr": break;
    }
    // `ans` is assigned by expression statements
    if (s.k === "expr" || s.k === "cmd") out.add("ans");
  }
  return out;
}

/** whether a syntax tree is nested more than `most` levels deep: what walks it by recursion, JSON.stringify and the
 * compiler (src/jit), would run out of stack */
function nestedDeeper(tree: unknown, most: number): boolean {
  let level: object[] = [tree as object];
  for (let k = 0; k <= most; k++) {
    const next: object[] = [];
    for (const x of level) for (const [name, v] of Object.entries(x)) if (v && typeof v === "object" && !AST_NOTES.has(name)) next.push(v);
    if (!next.length) return false;
    level = next;
  }
  return true;
}
/** the translator's own notes in the tree, which the compiler does not get (a frame may lead back into it) */
const AST_NOTES = new Set(["frame", "outer", "token", "col"]);

/** every name a statement list reads or assigns (not its nested functions') */
function usedNames(stmts: Stmt[], out = new Set<string>()): Set<string> {
  assigned(stmts, out);
  const walk = (list: Stmt[]) => {
    for (const s of list) {
      switch (s.k) {
        case "expr": freeNames(s.e, out); break;
        case "assign": freeNames(s.rhs, out); for (const l of s.lhs) if (l) for (const x of l.path) freeNames(x, out); break;
        case "if": for (const [c, b] of s.clauses) { freeNames(c, out); walk(b); } if (s.els) walk(s.els); break;
        case "for": freeNames(s.e, out); walk(s.body); break;
        case "while": freeNames(s.cond, out); walk(s.body); break;
        case "switch": freeNames(s.e, out); for (const [c, b] of s.cases) { freeNames(c, out); walk(b); } if (s.otherwise) walk(s.otherwise); break;
        case "try": walk(s.body); walk(s.handler); break;
        // (ls ./q, which is ls./q where ls is a variable)
        case "cmd": if (s.operand) { out.add(s.name); if (s.alt) walk(s.alt); } break;
      }
    }
  };
  walk(stmts);
  return out;
}

/** the names a function's nested functions, at any depth, assign, other than their own arguments and outputs */
function nestedAssigned(f: FuncDef, out = new Set<string>()): Set<string> {
  for (const n of f.nested ?? []) {
    for (const v of nestedAssigned(n, assigned(n.body))) if (!n.params.includes(v) && !n.outs.includes(v)) out.add(v);
  }
  return out;
}

/** a nested function's surroundings: the variables of each function it is nested in, outermost first, and the nested
 * functions it can call, by name, as their Python names, and the imports it inherits */
interface Nest { has: Set<string>[]; fns: Map<string, string>; imports?: string[]; persistents: Map<string, string> }

/** whether an assignment grows its own variable, c = [c, x] or s.f = [s.f; x]: the old value's elements then move to the
 * new one (_m._cat's keep) instead of being copied */
function growsSelf(lv: LValue, rhs: Expr): boolean {
  if (rhs.k !== "matrix" || rhs.cell || !lv.path.every((p) => p.k === "field")) return false;
  const name = [lv.name, ...lv.path.map((p) => (p as Extract<Expr, { k: "field" }>).name)].join(".");
  return rhs.rows.some((r) => r.some((x) => (x.k === "id" || x.k === "field") && unparse(x) === name));
}

/** the names a function's nested functions, at any depth, use */
function nestedUsed(f: FuncDef, out = new Set<string>()): Set<string> {
  for (const n of f.nested ?? []) nestedUsed(n, usedNames(n.body, out));
  return out;
}

/** the names a statement list assigns into (x(i) = v, x.f = v, x{i} = v, and x = [x, v], growsSelf) */
function indexAssigned(stmts: Stmt[], out = new Set<string>()): Set<string> {
  for (const s of stmts) {
    switch (s.k) {
      case "assign": for (const l of s.lhs) if (l && (l.path.length || (!s.multi && growsSelf(l, s.rhs)))) out.add(l.name); break;
      case "for": case "while": indexAssigned(s.body, out); break;
      case "if": for (const [, b] of s.clauses) indexAssigned(b, out); if (s.els) indexAssigned(s.els, out); break;
      case "switch": for (const [, b] of s.cases) indexAssigned(b, out); if (s.otherwise) indexAssigned(s.otherwise, out); break;
      case "try": indexAssigned(s.body, out); indexAssigned(s.handler, out); break;
      case "cmd": if (s.alt) indexAssigned(s.alt, out); break;
    }
  }
  return out;
}

const OP_FN: Record<string, string> = {
  "+": "plus", "-": "minus", ".*": "times", "*": "mtimes", "./": "rdivide", "/": "mrdivide", ".\\": "ldivide", "\\": "mldivide",
  ".^": "power", "^": "mpower", "==": "eq", "~=": "ne", "<": "lt", "<=": "le", ">": "gt", ">=": "ge", "&": "and_", "|": "or_",
};

// functions given the workspace (they read or write variables by name)
// clear's ItemType words, and those of them that clear the variables in scope
const CLEAR_ITEMTYPES = new Set(["all", "classes", "functions", "global", "import", "java", "mex", "variables"]);
const CLEAR_VARIABLE_ITEMTYPES = new Set(["all", "classes", "java", "variables"]);
// (whos's global and persistent attributes: the names the calling scope declares, passed to who, whos and save, whose MAT-files keep the global flag)
const wsDecl = (name: string, scope: { globals: Set<string>; persistents: Map<string, string> }): string =>
  (name === "who" || name === "whos" || name === "save") && (scope.globals.size || scope.persistents.size)
    ? `, (${JSON.stringify([...scope.globals].sort())}, ${JSON.stringify([...scope.persistents.keys()].sort())})` : "";
const WORKSPACE_FNS = new Set(["clear", "clearvars", "exist", "who", "whos", "load", "save", "isvarname_ws", "which", "run"]);

// functions that run text, or name variables by text, in the workspace of the code calling them (lib/_matlab_fn/language_eval.py)
const EVAL_FNS = new Set(["eval", "evalc", "evalin", "assignin", "input"]);

const NAMES_CALLER = /\b(evalin|assignin)\b/;

/** whether a function's code calls one of EVAL_FNS (a parameter of the name is a variable) */
function callsEval(f: FuncDef): boolean {
  const used = usedNames(f.body);
  for (const a of f.args) { if (a.dflt) freeNames(a.dflt, used); for (const v of a.validators) freeNames(v, used); }
  const cmd = (list: Stmt[]): boolean => list.some((s) => s.k === "cmd" ? EVAL_FNS.has(s.name) : bodies(s).some(cmd));
  return [...EVAL_FNS].some((n) => used.has(n) && !f.params.includes(n)) || cmd(f.body);
}

/** the statement lists inside a statement */
function bodies(s: Stmt): Stmt[][] {
  switch (s.k) {
    case "for": case "while": return [s.body];
    case "if": return [...s.clauses.map(([, b]) => b), ...(s.els ? [s.els] : [])];
    case "switch": return [...s.cases.map(([, b]) => b), ...(s.otherwise ? [s.otherwise] : [])];
    case "try": return [s.body, s.handler];
    default: return [];
  }
}

/** the names a statement list declares with global or persistent */
function declared(list: Stmt[], k: "global" | "persistent", out = new Set<string>()): Set<string> {
  for (const s of list) {
    if (s.k === k) for (const n of s.names) out.add(n);
    for (const b of bodies(s)) declared(b, k, out);
  }
  return out;
}

/** an assignment target's subscripts, made before the assignment: x(i)'s one by one, or the name of its path's list */
type Made = { subs: string[]; path?: undefined } | { path: string; subs?: undefined };

class Emitter {
  out: string[] = [];
  ind = "";
  tmp = 0;
  fnNames = new Set<string>();
  // (whether the program can clear a variable as it runs: only then do top-level reads
  // check that the variable still exists, so other programs' reads stay plain names)
  mayClear = false;
  // (the file this code is in, for mfilename: a Python expression, the program's own file at run time by default, a
  // path file's absolute path, or "" for code in no file)
  mfile = "_m._program_file()";
  // (the private folder this code's lookups see first after its own functions and imports, as MATLAB's function
  // precedence puts private functions before the current folder and the path: a Python expression, the program's own
  // folder's at run time (_m._prog_pv), a path file's folder's, or null where there is none when the code is
  // translated, which keeps every other program's lookups as they were, with no argument more to pass)
  pv: string | null = null;
  // (the path of a file in a private folder, a Python string literal: its functions' frames quote its own lines)
  privFile: string | null = null;
  // (the program's own file when it has an import statement, or a cell, as a cell before it may have had one: its
  // top-level imports are the workspace's at run time (_m._base_imports))
  ownTop = false;
  // (the import statements of the program or cell itself)
  topImports: string[] | undefined;
  // (a top-level lookup's top argument: True, or 2 in a script file the program calls, which is top-level code (a
  // script it names may run) whose imports are its own, its statements' import list, never the workspace's, the
  // caller's (_m.fn: top is True), Codex narrow and TESTS review on #18631, #18654)
  topLit = "True";
  // (the class whose methods are being emitted: their property reads and assignments pass its access checks)
  classCtx: string | null = null;
  // (the constructor's output, while its body is emitted: obj in obj@Super(args))
  private selfVar: string | undefined;
  /** whether that class has, or in a file of an @-folder may have, its own subsref or subsasgn: its methods index its
   * objects the built-in way, and say so to the runtime */
  ownIndex = false;
  /** in a helper function of a method's file: with the class's access, but not a method, so the runtime is told Name> */
  helper = false;
  // (in a class's constructor, whose statements alone set immutable properties)
  private making = false;
  // (while a chain on a top-level variable clear may have removed is emitted twice: as the variable's, or the name's)
  clearRoot: "var" | "fn" | null = null;
  // (a function or class file on the path: its functions never see the program's own local functions, which are the
  // program file's alone, so its lookups skip them)
  fileFns = false;
  // (a path file's absolute path, which keeps its functions' persistent variables apart from those of other files'
  // functions of the same names; "" for the program's own)
  path = "";
  // (a script file on the path, which a function may run: a catch in it has callers, as a function's has)
  inScriptFile = false;
  // (the file names evalin or assignin: its functions can be the caller whose variables these reach)
  callers = false;
  // (eval's text: the context it was given (evalCtx), and whether a function's, whose nargin is its own)
  evalCtx: string | null = null;
  evalInFn = false;
  /** a prefix of the temporaries' names: eval's text runs among those of the code that called it */
  pre = "";

  constructor(private funcs: FuncDef[], private filename: string, private cell = false) {
    for (const f of funcs) this.fnNames.add(f.name);
  }

  emit(line: string) { this.out.push(this.ind + line); }
  indent(f: () => void) {
    const saved = this.ind;
    this.ind += "    ";
    const n = this.out.length;
    f();
    if (this.out.length === n) this.emit("pass");
    this.ind = saved;
  }
  fresh(base = "_t") { return `${this.pre}${base}${++this.tmp}`; }

  /** a file of functions found on the path: its definitions only */
  functionFile(): string {
    this.emit("import _matlab as _m");
    this.funcs.forEach((f, k) => {
      this.helper = k > 0;
      this.funcDef(f);
    });
    return this.out.join("\n") + "\n";
  }

  /** a classdef file (lib/_matlab_classdef.py): its local functions, its methods under their own Python names (never
   * the file's local functions: a method named like a built-in doesn't take its calls), its properties' defaults as
   * functions evaluated once, when the class is first used, and the class defined from all of it */
  classFile(cd: ClassDefAst, path: string, qual = cd.name): string {
    this.emit("import _matlab as _m");
    const methods: string[] = [];
    this.ownIndex = /[\\/]@[^\\/]+[\\/][^\\/]+$/.test(path) || [...cd.methods.map((m) => m.f.name), ...cd.sigs.map((s) => s.name)].some((n) => n === "subsref" || n === "subsasgn") ||
      cd.supers.some((n) => n !== "handle" && n !== "event.EventData"); // (it may inherit them)
    // (the file's local functions: where the class has its own indexing, they index its objects as its methods do)
    if (this.ownIndex) { this.classCtx = qual; this.helper = true; }
    for (const f of cd.locals) this.funcDef(f);
    this.classCtx = null;
    this.helper = false;
    cd.methods.forEach((m, k) => {
      this.classCtx = qual;
      const self = m.f.name === cd.name && m.f.outs.length ? m.f.outs[0] : undefined;
      this.funcDef(m.f, { py: `_cdm${k}`, self });
      this.classCtx = null;
      methods.push(`(${JSON.stringify(m.f.name)}, _cdm${k}, ${pyLit(m.attrs)}, ${m.f.line}, ${m.col})`);
    });
    const defaults: string[] = [];
    cd.props.forEach((p, k) => {
      if (!p.dflt) return;
      const fn: FuncDef = { name: cd.name, params: [], outs: [], body: [], line: p.line, args: [] };
      const scope: Scope = { fn, vars: new Set(), globals: new Set(), persistents: new Map(), imports: importsOf([], this.fnNames) };
      this.emit(`def _cdd${k}():`);
      this.indent(() => this.emit(`return ${this.valueExpr(p.dflt!, scope)}`));
      defaults.push(`${JSON.stringify(p.name)}: _cdd${k}`);
    });
    const enums: string[] = [];
    cd.enums.forEach((m, k) => {
      const fn: FuncDef = { name: cd.name, params: [], outs: [], body: [], line: m.line, args: [] };
      const scope: Scope = { fn, vars: new Set(), globals: new Set(), persistents: new Map(), imports: importsOf([], this.fnNames) };
      this.classCtx = qual;
      this.emit(`def _cde${k}():`);
      this.indent(() => this.emit(`return ${this.argList(m.args, scope)}`));
      this.classCtx = null;
      enums.push(`(${JSON.stringify(m.name)}, _cde${k}, ${pyLit(m.attrs)})`);
    });
    // (the superclasses whose constructors the constructor calls: the others are called with no arguments before it)
    const ctor = cd.methods.find((m) => m.f.name === cd.name)?.f;
    const supercalls = ctor?.outs.length ? superCalls(ctor.body, ctor.outs[0]) : [];
    const meta = {
      events: cd.events, supercalls,
      name: cd.name, attrs: cd.attrs, supers: cd.supers, line: cd.line, file: path,
      props: cd.props.map((p) => ({ name: p.name, attrs: p.attrs, validated: p.validated, line: p.line, col: p.col })),
      sigs: cd.sigs, later: cd.later,
    };
    this.emit(`_m._cd().define(${pyLit(meta)}, [${methods.join(", ")}], {${defaults.join(", ")}}${enums.length ? `, [${enums.join(", ")}]` : ""})`);
    return this.out.join("\n") + "\n";
  }

  /** a script found on the path (lib/_matlab_files.py): its statements run in the caller's workspace, the
   * workspace's globals; an error leaves it with its frame; `return` ends it */
  scriptFile(stmts: Stmt[], src: string, name: string): string {
    this.callers = NAMES_CALLER.test(src);
    this.mayClear = mayClear(src);
    this.inScriptFile = true;
    this.emit("import _matlab as _m");
    this.emit("_L = 0");
    this.emit("try:");
    this.indent(() => {
      for (const f of this.funcs) this.funcDef(f);
      const scope: Scope = { fn: null, vars: new Set(), globals: new Set(), persistents: new Map(), imports: importsOf(stmts, this.fnNames) };
      this.stmts(stmts, scope);
    });
    this.emit("except _m.ScriptReturn:");
    this.indent(() => this.emit("pass"));
    this.emit("except _m._AnyError as _e:");
    this.indent(() => this.emit(`raise _m.trace(_e, ${JSON.stringify(name)}, _L)`));
    return this.out.join("\n") + "\n";
  }

  program(stmts: Stmt[], src: string): string {
    this.callers = NAMES_CALLER.test(src);
    this.mayClear = mayClear(src);
    this.emit("import _matlab as _m");
    this.emit(`_m.begin(${JSON.stringify(this.filename)}, ${JSON.stringify(src)})`);
    this.emit("_L = 0");
    this.topImports = importsOf(stmts, this.fnNames);
    this.ownTop = this.cell || /\bimport\b/.test(src);
    // (a script's imports apply to its whole body, the code before them too; a cell's run in turn, as at the prompt)
    if (this.topImports && !this.cell) this.emit(`_m.hoist_imports(${JSON.stringify(this.topImports)})`);
    this.emit("try:");
    this.indent(() => {
      for (const f of this.funcs) this.funcDef(f);
      const scope: Scope = { fn: null, vars: new Set(), globals: new Set(), persistents: new Map() };
      this.stmts(stmts, scope);
      // (the figures the program drew)
      this.emit("_m.end_program()");
    });
    this.emit("except _m._AnyError as _e:");
    // (a notebook cell's error is reported without ending the session: lib/_matlab.py's report_cell)
    this.indent(() => this.emit(this.cell ? "_m.report_cell(_e, _L)" : "_m.report(_e, _L)"));
    return this.out.join("\n") + "\n";
  }

  /** eval's text (matlabEvalToPython): its statements, with the calling scope's globals */
  evalText(stmts: Stmt[], scope: Scope): string {
    this.emit("import _matlab as _m");
    this.emit("_L = 0");
    this.stmts(stmts, scope);
    return this.out.join("\n") + "\n";
  }

  /** what eval's text needs to know of the code calling it, as a Python tuple of strings and, last, the private folder:
   * (kind, globals, persistents, local functions, imports, private folder's code, mfilename's, path file, in a function) */
  evalContext(kind: string, scope: Scope, globals = scope.globals, persistents = scope.persistents): string {
    const own = this.fileFns ? [...this.fnNames] : [];
    const words = [kind, [...globals].join(" "), [...persistents].flatMap(([n, key]) => [n, JSON.parse(key) as string]).join("\0"), own.join(" "), (scope.imports ?? []).join(" "),
      this.pv ?? "", this.mfile, this.fileFns ? "1" : "", scope.fn || this.evalInFn ? "1" : ""];
    return `(${words.map((w) => JSON.stringify(w)).join(", ")}, ${this.pv ?? "None"})`;
  }

  /** eval and its kin, bound to the workspace of the code naming them */
  evalFn(name: string, scope: Scope): string {
    let ws = "None", ctx: string;
    if (scope.anon) {
      // (an anonymous function's workspace: its parameters and what it captured)
      const vars = [...scope.vars].map((n) => `${JSON.stringify(pyName(n))}: ${pyName(n)}`);
      if (scope.fn || this.evalInFn) vars.push('"_a": _a', '"_nargout": _nargout');
      ws = `{${vars.join(", ")}}`;
      ctx = this.evalContext("anon", scope);
    } else if (this.evalCtx) ctx = this.evalCtx;
    else if (!scope.fn) ctx = this.evalContext(this.inScriptFile ? "script" : "base", scope);
    else if (scope.dyn) { ws = "_cw"; ctx = this.evalContext(scope.fn.nested ? "static" : "fn", scope); }
    else ctx = this.evalContext(this.classCtx ? "refuse a method of a class" : "refuse a nested function", scope);
    return `_m.ev().bound(${JSON.stringify(name)}, ${ws}, ${ctx}, globals())`;
  }

  /** in a function whose workspace text may change: whether the name, not a variable by the function's own text, has no
   * value now, and the value it has (refused where a function has the name too) */
  dynName(name: string, code: string, scope: Scope): [string, string] {
    const v = scope.dyn!.has(name) ? pyName(name) : `_dyn.get(${JSON.stringify(pyName(name))}, _m.UNDEF)`;
    return [`type(${v}) is _m.Undef`, `_m.ev().pick(${JSON.stringify(name)}, ${v}, lambda: ${code})`];
  }

  // -------- functions
  funcDef(f: FuncDef, opts: { py?: string; self?: string; nest?: Nest } = {}) {
    const py = opts.py ?? pyName(f.name);
    const varargin = f.params[f.params.length - 1] === "varargin";
    let params = varargin ? f.params.slice(0, -1) : f.params;
    const varargout = f.outs[f.outs.length - 1] === "varargout";
    // nested functions: a nested function's variables are those of a function it is nested in, which has them (its
    // arguments and outputs, what it assigns, and what it reads that a function nested in it assigns), shared as Python
    // nonlocals, except the nested function's own arguments and outputs; MATLAB's "Nested Functions" page
    const used = usedNames(f.body);
    const own = new Set([...f.params, ...f.outs]);
    // (its imports, then those of the functions it is nested in; import ns.name hides an outer variable of the name)
    const ownImps = importsOf(f.body, this.fnNames);
    const imports = opts.nest?.imports ? [...new Set([...(ownImps ?? []), ...opts.nest.imports])] : ownImps;
    for (const n of f.nested ?? []) {
      if (importsName(n.name, imports)) throw new MatlabSyntaxError(`the nested function '${n.name}' has the name of an imported function: rename it`, n.line, 1);
    }
    // (`ans` is never shared: each function's own, as MATLAB R2026b's rows show)
    const shared = opts.nest ? [...used].filter((v) => !own.has(v) && v !== "ans" && !importsName(v, imports) && opts.nest!.has.some((h) => h.has(v))) : [];
    const sharedSet = new Set(shared);
    const inNested = f.nested ? nestedAssigned(f) : null;
    const fromNested = inNested ? [...used].filter((v) => !own.has(v) && !sharedSet.has(v) && inNested.has(v)) : [];
    const nfns = new Map(opts.nest?.fns ?? []);
    for (const n of f.nested ?? []) nfns.set(n.name, `_nf_${pyName(n.name)}`);
    const scope: Scope = { fn: f, vars: new Set([...shared, ...fromNested]), globals: new Set(), persistents: new Map(shared.flatMap((n) => { const k = opts.nest!.persistents.get(n); return k ? [[n, k] as const] : []; })), imports, nfns: nfns.size ? nfns : undefined };
    this.emit(`def ${py}(_nargout, *_a):`);
    this.indent(() => {
      if (shared.length) this.emit(`nonlocal ${shared.map(pyName).join(", ")}`);
      // name-value arguments (opts.Name in an arguments block): the trailing pairs
      const nvParams = [...new Set(f.args.filter((a) => a.field).map((a) => a.name))];
      if (nvParams.length) {
        const names = f.args.filter((a) => a.field).map((a) => a.field!);
        const npos = params.length - nvParams.length;
        this.emit(`_a, _nv = _m.split_nv(_a, ${npos}, ${JSON.stringify(names)})`);
        params = params.filter((p) => !nvParams.includes(p));
      }
      const ps = params.map((p, k) => (p === "~" ? `_unused${k}` : pyName(p)));
      const names = JSON.stringify(params);
      if (params.length) this.emit(`${ps.join(", ")}${ps.length === 1 ? "," : ""} = _m.inargs(_a, ${names}, ${varargin ? "True" : "False"}, ${JSON.stringify(f.name)})`);
      else if (!varargin) this.emit(`_m.inargs(_a, [], False, ${JSON.stringify(f.name)})`);
      for (const p of params) if (p !== "~") scope.vars.add(p);
      if (varargin) {
        this.emit(`varargin = _m.varargin_(_a, ${params.length})`);
        scope.vars.add("varargin");
      }
      // arguments the function changes in place are its own copies (value semantics)
      // (also those its nested functions use, which may change them, or keep them in a handle)
      const changed = nestedUsed(f, indexAssigned(f.body));
      const dyn = !opts.nest && !this.classCtx && (this.callers || callsEval(f));
      if (dyn) for (const p of f.params) changed.add(p);
      // (a nested function that changes a variable it shares may have been given that variable's value)
      if (shared.some((v) => changed.has(v))) for (const p of f.params) changed.add(p);
      // (not the name-value structure, which argumentChecks makes; an argument left out of the call stays undefined)
      for (const p of [...params, ...(varargin ? ["varargin"] : [])]) if (p !== "~" && changed.has(p)) this.emit(`${pyName(p)} = _m.cp_def(${pyName(p)})`);
      // every other local starts undefined
      const locals = [...new Set([...f.outs, ...assigned(f.body), ...fromNested])].filter((n) => !f.params.includes(n) && !sharedSet.has(n));
      // (a class's constructor: its output starts as the object being made, defaults set)
      for (const n of locals) this.emit(n === opts.self ? `${pyName(n)} = _m.cd_self()` : `${pyName(n)} = _m.Undef(${JSON.stringify(n)})`);
      for (const o of f.outs) scope.vars.add(o);
      // (its nested functions, defined first: callable anywhere in it, as MATLAB's are)
      if (f.nested) {
        const has = new Set([...own, ...locals, ...shared]);
        const persistents = new Map([...(opts.nest?.persistents ?? [])].filter(([n]) => sharedSet.has(n) || !has.has(n)));
        for (const n of declared(f.body, "persistent")) persistents.set(n, this.persistKey(scope));
        const nest: Nest = { has: [...(opts.nest?.has ?? []), has], fns: nfns, imports, persistents };
        for (const n of f.nested) this.funcDef(n, { py: nfns.get(n.name), nest });
      }
      if (dyn) this.workspace(f, new Set([...f.params.filter((p) => p !== "~"), ...locals]), scope);
      this.emit(`_L = ${f.line}`);
      if (f.outArgs) this.outputChecks(f, scope);
      this.emit("try:");
      this.indent(() => {
        this.argumentChecks(f, scope);
        this.making = opts.self !== undefined;
        this.selfVar = opts.self;
        this.stmts(f.body, scope);
        this.selfVar = undefined;
        this.making = false;
        // (inside the try: an output's validation error is traced to its line)
        if (f.outArgs) this.emit(`return ${this.retExpr(f)}`);
      });
      this.emit("except _m._AnyError as _e:");
      // (a private file's function: its frame quotes that file's lines, not those of a path function of the name)
      const fr = this.privFile ? `_m.pframe(${JSON.stringify(f.name)}, ${this.privFile})` : JSON.stringify(f.name);
      this.indent(() => this.emit(`raise _m.trace(_e, ${fr}, _L)`));
      this.emit(`return ${this.retExpr(f)}`);
    });
    if (this.callers && !opts.nest && !this.classCtx) this.emit(`${py} = _m.ev().caller(${py})`);
    // (with an arguments block: the positional arguments declared, nargin(fun)'s count)
    const npos = f.args.length ? `, ${f.params.filter((p) => !f.args.some((a) => a.field && a.name === p)).length}` : "";
    this.emit(`${py} = _m.Function(${py}, ${JSON.stringify(f.name)}, ${f.params.length}, ${f.outs.length}, ${varargin ? "True" : "False"}, ${varargout ? "True" : "False"}${npos})`);
    // (SAGEBRUSH_MATLAB_JIT=force compiles every function, as if each were marked: for tests)
    if (f.jit || (typeof process !== "undefined" && process.env?.SAGEBRUSH_MATLAB_JIT === "force")) this.jitMark(f, py, imports?.length ? "import statements" : this.callers || callsEval(f) ? "eval or a function like it" : opts.nest || f.nested ? "nested functions" : this.classCtx ? "a class's method" : null);
  }

  /** _cw, a function's workspace for text (eval): _cw() gives its variables and _dyn, those only text has made;
   * _cw(values, dyn) sets them */
  private workspace(f: FuncDef, own: Set<string>, scope: Scope) {
    scope.dyn = own;
    const names = [...own].map(pyName);
    const pers = [...declared(f.body, "persistent")].filter((n) => own.has(n));
    // (a persistent variable's value now, once the function has declared it; setting one is persistent_set's)
    const value = (n: string) => pers.includes(n) ? `${pyName(n)} if type(${pyName(n)}) is _m.Undef else _m.persistent_get(${this.persistKey(scope)}, ${JSON.stringify(n)})` : pyName(n);
    this.emit("_dyn = {}");
    this.emit("def _cw(_s=None, _d=None):");
    this.indent(() => {
      this.emit(`nonlocal ${[...names, "_dyn"].join(", ")}`);
      this.emit(`if _s is None: return {${[...own].map((n) => `${JSON.stringify(pyName(n))}: ${value(n)}`).join(", ")}}, _dyn, (_a, _nargout)`);
      for (const n of own) this.emit(`${pyName(n)} = _s[${JSON.stringify(pyName(n))}] if ${JSON.stringify(pyName(n))} in _s else _m.Undef(${JSON.stringify(n)})`);
      this.emit("_dyn = _d");
    });
    if (this.callers) this.emit(`_m.ev().enter(_cw, ${this.evalContext(f.nested ? "static" : "fn", scope, declared(f.body, "global"), new Map(pers.map((n) => [n, this.persistKey(scope)])))}, globals())`);
  }

  // (whether a mark of this file has given its functions' names)
  private jitNamed = false;

  /** A function marked %#jit: its syntax tree, for the compiler (src/jit/matlab-dispatch.ts), or why it has none;
   * the file's functions' Python names, with the first mark alone that has a tree (a copy in each would make a file of
   * n marked functions n^2 long; those with a tree are all at the file's level, so they run in this order, one after
   * another, while a nested function's runs when its parent is called); and what a name it uses is, found as its own
   * code finds it. */
  private jitMark(f: FuncDef, py: string, why: string | null) {
    if (nestedDeeper(f, 400)) why ??= "an expression or statement nested too deeply";
    const tree = why ? { why } : { name: f.name, params: f.params, outs: f.outs, args: f.args, outArgs: f.outArgs, body: f.body };
    const json = JSON.stringify(tree, (k, v) => (AST_NOTES.has(k) ? undefined : v));
    const names = why || this.jitNamed ? "None" : JSON.stringify(JSON.stringify(Object.fromEntries([...this.fnNames].map((n) => [n, pyName(n)]))));
    if (!why) this.jitNamed = true;
    this.emit(`_m.jit(${py}, ${JSON.stringify(json)}, ${names}, lambda _n: _m.${this.fileFns ? "fnf" : "fn"}(_n${this.pvArg()}))`);
  }

  /** an arguments block's defaults, conversions and validations, in order */
  argumentChecks(f: FuncDef, scope: Scope) {
    const nv = new Map<string, ArgEntry[]>();
    let pos = 0;
    for (const a of f.args) {
      if (a.field) {
        if (!nv.has(a.name)) nv.set(a.name, []);
        nv.get(a.name)!.push(a);
        continue;
      }
      pos = f.params.indexOf(a.name) + 1;
      const v = pyName(a.name);
      this.emit(`_L = ${a.line}`);
      if (a.dflt) this.emit(`if _m._is_a(${v}, _m.Undef): ${v} = ${this.valueExpr(a.dflt, scope)}`);
      // (an argument without a default is required, whether the body uses it or not)
      else if (pos && a.name !== "varargin") this.emit(`if _m._is_a(${v}, _m.Undef): raise _m.missing_arg()`);
      this.emitArgCheck(v, a, `${pos}`, scope);
    }
    for (const [name, entries] of nv) {
      const v = pyName(name);
      scope.vars.add(name);
      // defaults first, then the caller's values (each converted and validated)
      this.emit(`${v} = _m.Struct([{}], (1, 1), [])`);
      for (const a of entries) {
        this.emit(`_L = ${a.line}`);
        const fld = JSON.stringify(a.field);
        this.emit(`if _m.nv_has(_nv, ${fld}):`);
        this.indent(() => this.emit(`${v} = _m.assign(${v}, [("f", ${fld})], _m.nv_get(_nv, ${fld}))`));
        if (a.dflt) {
          this.emit("else:");
          this.indent(() => this.emit(`${v} = _m.assign(${v}, [("f", ${fld})], ${this.valueExpr(a.dflt!, scope)})`));
        }
        this.emit(`if ${fld} in ${v}.fields:`);
        this.indent(() => {
          this.emit(`_t = _m.field(${v}, ${fld})`);
          this.emitArgCheck("_t", a, JSON.stringify(a.field), scope);
          this.emit(`${v} = _m.assign(${v}, [("f", ${fld})], _t)`);
        });
      }
    }
  }

  /** _oc, what a function with an arguments (Output) block returns through: the outputs asked for, converted and
   * validated as the block says (its parameters are the outputs, so the function's own variables stay as they are) */
  outputChecks(f: FuncDef, scope: Scope) {
    this.emit(`def _oc(_nargout, ${f.outs.map(pyName).join(", ")}):`);
    this.indent(() => {
      this.emit("nonlocal _L");
      for (const a of f.outArgs!) {
        const k = f.outs.indexOf(a.name);
        this.emit(`if ${k === 0 ? "True" : `_nargout > ${k}`}:`);
        this.indent(() => {
          this.emit(`_L = ${a.line}`);
          this.emitArgCheck(pyName(a.name), a, `(${JSON.stringify(a.name)},)`, scope);
        });
      }
      this.emit(`return ${this.retCall(f)}`);
    });
  }

  emitArgCheck(v: string, a: ArgEntry, pos: string, scope: Scope) {
    if (a.dims || a.cls) {
      const dims = a.dims ? `[${a.dims.map((d) => (d === null ? "None" : `${d}`)).join(", ")}]` : "None";
      this.emit(`if not _m._is_a(${v}, _m.Undef): ${v} = _m.arg_check(${v}, ${dims}, ${a.cls ? JSON.stringify(a.cls) : "None"}, ${pos})`);
    }
    for (const val of a.validators) {
      // a validator named alone gets the value; a call names its arguments
      let call: string;
      if (val.k === "id") call = `_m.call(${this.lookup(val.name, scope)}, [${v}], 0)`;
      else if (val.k === "index" && !val.brace && val.e.k === "id") {
        const ve = { ...val } as any;
        call = this.indexExpr(ve, scope, "0");
      } else call = this.expr(val, scope);
      this.emit(`if not _m._is_a(${v}, _m.Undef): _m.validate(lambda: ${call}, ${pos})`);
    }
  }

  retExpr(f: FuncDef) {
    return f.outArgs ? `_oc(_nargout, ${f.outs.map(pyName).join(", ")})` : this.retCall(f);
  }

  retCall(f: FuncDef) {
    const varargout = f.outs[f.outs.length - 1] === "varargout";
    // (an output that is also an argument may still be the caller's value: b = f(a) of function x = f(x))
    // (one that a nested function uses may be read or changed later, through a handle to that function)
    const kept = nestedUsed(f);
    const out = (n: string) => (kept.has(n) ? `_m.cp_def(${pyName(n)})` : !f.params.includes(n) ? pyName(n) : n === "varargin" ? `_m.cp(${pyName(n)})` : `_m.own(${pyName(n)}, _a)`);
    return `_m.ret(_nargout, [${f.outs.map(out).join(", ")}], ${JSON.stringify(f.name)}, ${varargout ? "True" : "False"})`;
  }

  // -------- statements
  stmts(list: Stmt[], scope: Scope) {
    for (const s of list) this.stmt(s, scope);
  }

  stmt(s: Stmt, scope: Scope) {
    this.emit(`_L = ${s.line}`);
    // (a function's or a script file's import statements: its list already, given to its lookups)
    if (scope.imports && ownImport(s)) return;
    switch (s.k) {
      case "expr": return this.exprStmt(s.e, s.print, scope);
      case "cmd": {
        if (s.operand) return this.operandStmt(s, scope);
        return this.exprStmt(commandCall(s), s.print, scope);
      }
      case "assign": return this.assign(s, scope);
      case "if": {
        s.clauses.forEach(([c, body], k) => {
          this.emit(`${k === 0 ? "if" : "elif"} ${this.cond(c, scope)}:`);
          this.indent(() => this.stmts(body, scope));
        });
        if (s.els) {
          this.emit("else:");
          this.indent(() => this.stmts(s.els!, scope));
        }
        return;
      }
      case "for": {
        const v = s.v;
        const it = this.iterable(s.e, scope);
        for (const n of assigned(s.body)) scope.vars.add(n);
        scope.vars.add(v);
        // (a loop that never runs leaves its variable empty)
        const t = this.fresh();
        this.emit(`${t} = ${it}`);
        this.emit(`${pyName(v)} = _m.EMPTY`);
        this.afterAssign(v, scope);
        this.emit(`for ${pyName(v)} in ${t}:`);
        this.indent(() => {
          this.afterAssign(v, scope);
          this.stmts(s.body, scope);
        });
        return;
      }
      case "while": {
        for (const n of assigned(s.body)) scope.vars.add(n);
        this.emit(`while ${this.cond(s.cond, scope)}:`);
        this.indent(() => this.stmts(s.body, scope));
        return;
      }
      case "switch": {
        const v = this.fresh();
        this.emit(`${v} = _m.switch_value(${this.one(s.e, scope)})`);
        if (!s.cases.length) {
          if (s.otherwise) this.stmts(s.otherwise, scope);
          return;
        }
        s.cases.forEach(([c, body], k) => {
          this.emit(`${k === 0 ? "if" : "elif"} _m.case_match(${v}, ${this.one(c, scope)}):`);
          this.indent(() => this.stmts(body, scope));
        });
        if (s.otherwise) {
          this.emit("else:");
          this.indent(() => this.stmts(s.otherwise!, scope));
        }
        return;
      }
      case "try": {
        this.emit("try:");
        this.indent(() => this.stmts(s.body, scope));
        this.emit("except _m.Catchable as _e:");
        this.indent(() => {
          if (s.id) {
            scope.vars.add(s.id);
            // (where it was caught, for the stack isequal compares: the file, the function and the line its try
            // body was at, _L, and whether the frame has callers, lib/_matlab.py's _throw_site)
            const at = JSON.stringify(this.filename + ":" + (scope.fn ? scope.fn.name : ""));
            this.emit(`${pyName(s.id)} = _m.caught(_e, (${at}, _L), ${scope.fn || this.inScriptFile ? "True" : "False"})`);
            this.afterAssign(s.id, scope);
          } else this.emit("_m.caught(_e)");
          this.stmts(s.handler, scope);
        });
        return;
      }
      case "break": this.emit("break"); return;
      case "continue": this.emit("continue"); return;
      case "return":
        if (scope.fn) this.emit(`return ${this.retExpr(scope.fn)}`);
        else this.emit("raise _m.ScriptReturn()");
        return;
      case "global":
        for (const n of s.names) {
          scope.vars.add(n);
          scope.globals.add(n);
          this.emit(`${pyName(n)} = _m.${scope.fn ? "global_get" : "global_decl"}(${JSON.stringify(n)})`);
        }
        return;
      case "persistent":
        for (const n of s.names) {
          scope.vars.add(n);
          scope.persistents.set(n, this.persistKey(scope));
          this.emit(`${pyName(n)} = ${this.varRead(n, scope)}`);
        }
        return;
    }
  }

  /** ls ./q: the command, or ls./q where ls is a variable when the line runs (MATLAB's page "Choose Command Syntax or
   * Function Syntax").  In a function its text says which names are variables; only clear makes one a command again */
  private operandStmt(s: Extract<Stmt, { k: "cmd" }>, scope: Scope) {
    const { name, alt } = s;
    const known = this.isVar(name, scope);
    const msg = `${name} is a variable here, so this line is not a command, and it is no expression that Sagebrush can read. Write ${name}('...') after clear ${name}.`;
    const asVariable = () => {
      if (!alt) { this.emit(`raise _m._err(${JSON.stringify(msg)})`); return; }
      scope.vars.add(name);
      alt.forEach((a, k) => this.stmt(k === alt.length - 1 && "print" in a ? { ...a, print: s.print } : a, scope));
      if (!known && !assigned(alt).has(name)) scope.vars.delete(name);
    };
    const asCommand = () => {
      if (s.err !== undefined) { this.emit(`raise _m._err(${JSON.stringify(s.err)})`); return; }
      scope.vars.delete(name);
      this.exprStmt(commandCall(s), s.print, scope);
      if (known) scope.vars.add(name);
    };
    if (scope.fn && !(known && this.mayClear)) {
      const why = known ? (alt ? undefined : msg) : s.err;
      if (why !== undefined) throw new MatlabSyntaxError(why, s.line, s.col);
      return known ? asVariable() : asCommand();
    }
    const py = pyName(name);
    // (a function of the file is no variable)
    const variable = scope.fn ? `not _m.is_cleared(${py})` : this.isFn(name, scope) ? `(${JSON.stringify(py)} in globals() and _m.wsvar(${py}))` : this.inWs(py, name, scope);
    this.emit(`if ${variable}:`);
    this.indent(asVariable);
    this.emit("else:");
    this.indent(asCommand);
  }

  /** the function whose persistent variables code in scope names: its file and its name */
  persistKey(scope: Scope): string {
    const name = scope.fn?.name ?? "";
    return JSON.stringify(this.path ? `${this.path}>${this.classCtx ? this.classCtx + "." : ""}${name}` : name);
  }

  /** after a variable changes: globals and persistents are written back */
  afterAssign(name: string, scope: Scope) {
    if (scope.globals.has(name)) this.emit(`_m.global_set(${JSON.stringify(name)}, ${pyName(name)})`);
    if (scope.persistents.has(name)) this.emit(`_m.persistent_set(${scope.persistents.get(name)}, ${JSON.stringify(name)}, ${pyName(name)})`);
  }

  cond(e: Expr, scope: Scope): string {
    if (e.k === "bin" && (e.op === "&&" || e.op === "||")) return this.binExpr(e, scope, true);
    if (e.k === "bin" && (e.op === "&" || e.op === "|")) return this.condChain(e, scope, true);
    return `_m.cond(${this.condValue(e, scope)})`;
  }

  /** an operand of a condition's operators: an & or | in it short-circuits too, however the operators nest */
  condValue(e: Expr, scope: Scope): string {
    if (e.k === "bin" && (e.op === "&&" || e.op === "||")) return this.binExpr(e, scope, true);
    if (e.k === "bin" && (e.op === "&" || e.op === "|")) return this.condChain(e, scope, false);
    if (e.k === "un" && (e.op === "~" || e.op === "!")) return `_m.not_(${this.condValue(e.e, scope)})`;
    return this.one(e, scope);
  }

  /** a chain of & (or of |) in a condition, where they short-circuit as && and || do (if's and while's pages): one
   * flat Python and (or or), each step tested inline as most operands are true or false. No lambda holds the right
   * operand: it would see its own locals() (exist('x', 'var')) and slow every variable it names. top: the chain is
   * the whole condition, else its value goes on to another operator */
  condChain(e: BinExpr, scope: Scope, top: boolean): string {
    const rest: Expr[] = [];
    let x: Expr = e;
    while (x.k === "bin" && x.op === e.op) { rest.push(x.r); x = x.l; }
    const t = this.fresh(), and = e.op === "&";
    const parts: string[] = [];
    let v = this.condValue(x, scope);
    for (let r = rest.pop(); r; r = rest.pop()) {
      parts.push(and
        ? `(${t} := ${v}) is not False and (${t} is True or not _m.decides_and(${t}${top ? "" : ", True"}))`
        : `(${t} := ${v}) is True or ${t} is not False and _m.decides_or(${t})`);
      v = `_m.${and ? "and_" : "or_"}(${t}, ${this.condValue(r, scope)})`;
    }
    parts.push(top ? `_m.cond(${v})` : v);
    return `(${parts.join(and ? " and " : " or ")})`;
  }

  iterable(e: Expr, scope: Scope): string {
    if (e.k === "range") {
      return e.step ? `_m.frange3(${this.one(e.a, scope)}, ${this.one(e.step, scope)}, ${this.one(e.b, scope)})` : `_m.frange(${this.one(e.a, scope)}, ${this.one(e.b, scope)})`;
    }
    const code = this.one(e, scope);
    return `_m.columns(${this.aliases(e) ? `_m.cp(${code})` : code}${this.ctxArg()})`;
  }

  exprStmt(e: Expr, print: boolean, scope: Scope) {
    // a variable alone: displayed by its name
    if (e.k === "id" && this.isVar(e.name, scope)) {
      const v = this.varRead(e.name, scope);
      if (print) this.emit(`_m.display(${JSON.stringify(e.name)}, ${v}${this.ctxArg()})`);
      else this.emit(this.isLocal(e, scope) ? `_m.given(${v})` : v);
      return;
    }
    if (e.k === "id" && this.importCall(e.name, [], "0", scope)) e = { k: "index", e, brace: false, args: [], frame: { code: "", n: 0, cur: 0 } };
    if (e.k === "id" && WORKSPACE_FNS.has(e.name) && !this.isFn(e.name, scope) && !this.imported(e.name, scope)) {
      // (whos, clear, ... alone: they see the workspace)
      e = { k: "index", e, brace: false, args: [], frame: { code: "", n: 0, cur: 0 } };
    }
    const t = this.fresh();
    if ((e.k === "index" && e.brace) || e.k === "field" || e.k === "dynfield") {
      // a comma-separated list, c{:} or s.a of a struct array: each value becomes ans in turn and
      // is displayed, as MATLAB shows idx{:} (none for an empty list)
      this.emit(`for ${t} in ${this.csList(e, scope, true)}:`);
      this.indent(() => {
        this.emit(`if ${t} is not _m.NOVAL:`);
        this.indent(() => {
          scope.vars.add("ans");
          this.emit(`ans = _m.cp(${t})`);
          if (print) this.emit(`_m.display("ans", ans${this.ctxArg()})`);
        });
      });
      return;
    }
    if (e.k === "id" && (scope.dyn || (!this.isFn(e.name, scope) && !scope.fn))) {
      // a variable of the workspace, or a function called with no arguments
      this.emit(`${t} = _m.bare(${this.lookup(e.name, scope)}, ${JSON.stringify(e.name)}, ${print ? "True" : "False"})`);
    } else if (e.k === "id") {
      this.emit(`${t} = _m.call(${this.lookup(e.name, scope)}, [], 0)`);
    } else if (e.k === "index" && !e.brace) {
      this.emit(`${t} = ${this.indexExpr(e, scope, "0")}`);
    } else if (e.k === "index" && e.brace) {
      // (c{:} and the like, a comma-separated list: each value is ans in turn, and
      // displayed so, as MATLAB shows idx{:})
      this.emit(`for ${t} in ${this.csList(e, scope, true)}:`);
      this.indent(() => {
        scope.vars.add("ans");
        this.emit(`ans = _m.cp(${t})`);
        if (print) this.emit(`_m.display("ans", ans${this.ctxArg()})`);
      });
      return;
    } else {
      this.emit(`${t} = ${this.expr(e, scope)}`);
    }
    this.emit(`if ${t} is not _m.NOVAL:`);
    this.indent(() => {
      scope.vars.add("ans");
      this.emit(`ans = ${t}`);
      if (print) this.emit(`_m.display("ans", ans${this.ctxArg()})`);
    });
  }

  assign(s: Extract<Stmt, { k: "assign" }>, scope: Scope) {
    if (!s.multi) {
      const lv = s.lhs[0]!;
      const last = lv.path.at(-1);
      // (x(i) = [] deletes only when the right side is the literal [] (also [ ], ([]), [[]]) or ''; any other
      // empty value, E = [] then x(i) = E, is an ordinary assignment)
      const grows = !scope.globals.has(lv.name) && growsSelf(lv, s.rhs);
      const value = grows ? this.matrix(s.rhs as Extract<Expr, { k: "matrix" }>, scope, this.oldValue(lv, scope)) : this.valueExpr(s.rhs, scope);
      const rhs = last?.k === "index" && !last.brace && isNullLiteral(s.rhs) ? `_m.null_assign(${value})` : value;
      this.store(lv, rhs, scope);
      if (s.print) this.emit(`_m.display(${JSON.stringify(lv.name)}, ${pyName(lv.name)}${this.ctxArg()})`);
      return;
    }
    // [S.a] = ..., [S(i).a] = ..., [S.(name)] = ... and [C{i}] = ...: one output for each element of S or C they select
    // (MATLAB's comma-separated list on the left, as [S.a] = deal(A1,A2,A3) fills S(1..3).a), at any depth: [s.c{1:2}] = ...
    const list = (lv: LValue | null): lv is LValue => {
      const p = lv?.path.at(-1);
      return !!p && (p.k !== "index" || p.brace);
    };
    // (every target's subscripts are made first, in order, before the right side runs: an `end` or a variable in them is
    // what it was before the assignment. One that is a variable the assignment changes in place is copied)
    const changed = new Set(s.lhs.flatMap((lv) => (lv?.path.length ? [lv.name] : [])));
    const made: (Made | undefined)[] = [];
    const paths: string[] = [];
    const poss: string[] = [];
    const ctx = this.classCtx ? `, ${this.ctxLit()}` : "";
    const counts: string[] = s.lhs.map((lv, k) => {
      if (!list(lv)) {
        if (lv) made[k] = this.makeSubs(lv, changed, scope);
        return "1";
      }
      // (a list's elements chosen before the right side too)
      const base = this.held(lv.name, scope) ? this.varRead(lv.name, scope) : this.storeBase(lv, scope);
      paths[k] = this.pathList(lv, base, scope, changed);
      poss[k] = this.fresh();
      this.emit(`${poss[k]} = _m.cs_select(${base}, ${paths[k]}, ${JSON.stringify(lv.name)}${ctx})`);
      const c = this.fresh();
      this.emit(`${c} = _m.cs_count(${poss[k]})`);
      return c;
    });
    const n = counts.every((c) => c === "1") ? String(s.lhs.length) : `(${counts.join(" + ")})`;
    const t = this.fresh();
    const r = s.rhs;
    let code: string;
    if (r.k === "index" && !r.brace) code = this.indexExpr(r, scope, n);
    else if (r.k === "id" && !this.isVar(r.name, scope)) code = `_m.call(${this.lookup(r.name, scope)}, [], ${n})`;
    else if (r.k === "index" && r.brace) code = `_m.brace_n(${this.onceBase(r.frame, this.expr(r.e, scope, true))}, ${this.argList(r.args, scope, false, r.frame)}, ${n}${this.braceCtx()})`;
    else if (r.k === "field" || r.k === "dynfield") {
      // (a method is called for all n)
      const name = r.k === "field" ? JSON.stringify(r.name) : `_m.fieldname(${this.expr(r.name, scope)})`;
      code = `_m.field_n(${this.fieldBase(r.e, scope)}, ${name}, ${n}${this.classCtx ? `, ${this.ctxLit()}` : ""})`;
    }
    else code = this.expr(r, scope);
    this.emit(`${t} = _m.nout(${code}, ${n})`);
    let off = "0";
    s.lhs.forEach((lv, k) => {
      if (list(lv)) {
        this.emit(`${pyName(lv.name)} = _m.cs_set(${this.storeBase(lv, scope)}, ${paths[k]}, ${t}[${off}:${off} + ${counts[k]}], ${poss[k]}${ctx})`);
        scope.vars.add(lv.name);
        this.afterAssign(lv.name, scope);
      } else if (lv) this.store(lv, `${t}[${off}]`, scope, made[k]);
      off = counts[k] === "1" ? (off === "0" ? "1" : `${off} + 1`) : `${off} + ${counts[k]}`;
    });
    if (s.print) for (const lv of s.lhs) if (lv) this.emit(`_m.display(${JSON.stringify(lv.name)}, ${pyName(lv.name)}${this.ctxArg()})`);
  }

  /** an assignment's right side: a fresh value (a variable's is copied) */
  valueExpr(e: Expr, scope: Scope): string {
    const code = this.expr(e, scope);
    return this.aliases(e) ? `_m.cp(${code})` : code;
  }
  aliases(e: Expr) {
    return (e.k === "id") || e.k === "field" || e.k === "dynfield" || (e.k === "index" && e.brace);
  }

  /** the value an assignment to lv (a variable, or fields of one) is about to replace, None when there is none */
  oldValue(lv: LValue, scope: Scope): string {
    const name = pyName(lv.name);
    const base = scope.persistents.has(lv.name) ? this.varRead(lv.name, scope) : scope.fn ? name : `(${name} if ${inWorkspace(name)} else None)`;
    const path = lv.path.map((p) => `("f", ${JSON.stringify((p as Extract<Expr, { k: "field" }>).name)})`);
    return path.length ? this.peekCall(base, `[${path.join(", ")}]`, false) : base;
  }

  /** the value of lv's variable that an assignment to a part of it changes, None when there is none */
  storeBase(lv: LValue, scope: Scope): string {
    const name = pyName(lv.name);
    return this.held(lv.name, scope) ? this.ownedRead(lv.name, scope)
      : scope.fn ? name : `(${name} if ${this.inWs(name, lv.name, scope)} else None)`;
  }

  /** lv's path with an `end` in it, made once, in order, into a list the ends read (so a computed subscript,
   * s(tick()).a(min(end, 5)) = v, is evaluated once); the list's name */
  pathList(lv: LValue, base: string, scope: Scope, changed?: Set<string>): string {
    const tp = this.fresh("_p");
    this.emit(`${tp} = []`);
    for (const p of lv.path) {
      if (p.k === "field") this.emit(`${tp}.append(("f", ${JSON.stringify(p.name)}))`);
      else if (p.k === "dynfield") this.emit(`${tp}.append(("f", _m.fieldname(${this.expr(p.name, scope)})))`);
      else if (p.k === "index") {
        p.frame.code = this.peekCall(base, tp);
        this.emit(`${tp}.append((${p.brace ? '"b"' : '"p"'}, ${this.keptArgs(p, changed, scope)}))`);
      }
    }
    return tp;
  }

  /** a list of subscripts, copied when one is of a variable in changed, which may change in place before they are used */
  keptArgs(p: Extract<Expr, { k: "index" }>, changed: Set<string> | undefined, scope: Scope): string {
    const code = this.argList(p.args, scope, false, p.frame);
    return changed && this.uses(p.args, changed) ? `_m.cps(${code})` : code;
  }
  uses(args: Expr[], names: Set<string>): boolean {
    const free = new Set<string>();
    for (const a of args) freeNames(a, free);
    return [...free].some((n) => names.has(n));
  }

  /** whether x(i) or x(i, j) is stored without a path */
  plainSubs(lv: LValue): Expr[] | null {
    const p0 = lv.path[0];
    return lv.path.length === 1 && p0.k === "index" && !p0.brace && (p0.args.length === 1 || p0.args.length === 2) &&
      p0.args.every((a) => a.k !== "colon" && !(a.k === "index" && a.brace) && a.k !== "field" && a.k !== "dynfield") ? p0.args : null;
  }

  /** the subscripts of one of several targets, made before any of them is assigned */
  makeSubs(lv: LValue, changed: Set<string>, scope: Scope): Made | undefined {
    if (!lv.path.some((p) => p.k === "index" || p.k === "dynfield")) return undefined;
    const base = this.held(lv.name, scope) ? this.varRead(lv.name, scope) : this.storeBase(lv, scope);
    const plain = this.plainSubs(lv);
    if (!plain) return { path: this.pathList(lv, base, scope, changed) };
    (lv.path[0] as Extract<Expr, { k: "index" }>).frame.code = base;
    return { subs: plain.map((a) => {
      const code = this.expr(a, scope);
      if (a.k === "num") return code;
      const t = this.fresh();
      this.emit(`${t} = ${this.uses([a], changed) ? `_m.cp(${code})` : code}`);
      return t;
    }) };
  }

  /** lv = value; made: its subscripts, when they were made before */
  store(lv: LValue, value: string, scope: Scope, made?: Made) {
    const name = pyName(lv.name);
    if (!lv.path.length) {
      this.emit(`${name} = ${value}`);
      scope.vars.add(lv.name);
      this.afterAssign(lv.name, scope);
      return;
    }
    const base = this.storeBase(lv, scope);
    // x(i) = v and x(i, j) = v: the common cases, without the path
    const plain = this.plainSubs(lv);
    if (plain) {
      (lv.path[0] as Extract<Expr, { k: "index" }>).frame.code = base;
      const subs = made?.subs ?? plain.map((a) => this.expr(a, scope));
      const own = this.classCtx && this.ownIndex;
      if (this.held(lv.name, scope)) {
        // (a global: the index and the value first, which may call functions
        // that change it, then the registry's value at that point as the base)
        const t = this.fresh();
        this.emit(`${t} = [${subs.join(", ")}, ${value}]`);
        this.emit(`${name} = ${own ? this.assignCall(base, `[("p", ${t}[:-1])]`, `${t}[-1]`) : `_m.set${subs.length}(${base}, *${t})`}`);
        scope.vars.add(lv.name);
        this.afterAssign(lv.name, scope);
        return;
      }
      this.emit(`${name} = ${own ? this.assignCall(base, `[("p", [${subs.join(", ")}])]`, value) : `_m.set${subs.length}(${base}, ${subs.join(", ")}, ${value})`}`);
      scope.vars.add(lv.name);
      this.afterAssign(lv.name, scope);
      return;
    }
    // the path, outermost first; `end` in an index refers to the part so far
    const parts: string[] = [];
    if (made?.path || lv.path.some((p) => p.k === "index" && p.frame.used)) {
      // (a global keeps its order, the path and the value first, then the registry's value as base)
      const tp = made?.path ?? this.pathList(lv, base, scope);
      if (this.held(lv.name, scope)) {
        const tv = this.fresh();
        this.emit(`${tv} = ${value}`);
        this.emit(`${name} = ${this.assignCall(base, tp, tv)}`);
      } else {
        this.emit(`${name} = ${this.assignCall(base, tp, value)}`);
      }
      scope.vars.add(lv.name);
      this.afterAssign(lv.name, scope);
      return;
    }
    for (const p of lv.path) {
      if (p.k === "field") parts.push(`("f", ${JSON.stringify(p.name)})`);
      else if (p.k === "dynfield") parts.push(`("f", _m.fieldname(${this.expr(p.name, scope)}))`);
      else if (p.k === "index") {
        p.frame.code = this.peekCall(base, `[${parts.join(", ")}]`);
        parts.push(`(${p.brace ? '"b"' : '"p"'}, ${this.argList(p.args, scope, false, p.frame)})`);
      }
    }
    if (this.held(lv.name, scope)) {
      // (a global: the path and the value first, then the registry's value)
      const tp = this.fresh(), tv = this.fresh();
      this.emit(`${tp} = [${parts.join(", ")}]`);
      this.emit(`${tv} = ${value}`);
      this.emit(`${name} = ${this.assignCall(base, tp, tv)}`);
    } else {
      this.emit(`${name} = ${this.assignCall(base, `[${parts.join(", ")}]`, value)}`);
    }
    scope.vars.add(lv.name);
    this.afterAssign(lv.name, scope);
  }

  /** the value at a path, for its `end`s (forEnd: a class's own subsref gives it), or for growsSelf: in a class's
   * methods, with the class for its access checks */
  peekCall(base: string, path: string, forEnd = true): string {
    return `_m.peek(${base}, ${path}${this.classCtx ? `, ${this.ctxLit()}` : forEnd ? ", None" : ""}${forEnd ? ', "end"' : ""})`;
  }

  private ctxLit(): string {
    return JSON.stringify(this.classCtx + (this.helper ? ">" : ""));
  }

  /** ctxArg for c{...}, which only a class with its own indexing reads differently */
  braceCtx(): string {
    return this.ownIndex ? this.ctxArg() : "";
  }

  /** the class whose methods this is in, as a last argument, for access to its private methods */
  ctxArg(key = ""): string {
    return this.classCtx ? `, ${key}${this.ctxLit()}` : "";
  }

  /** an assignment's call: in a class's methods, with the class for its access checks */
  assignCall(base: string, path: string, value: string): string {
    return this.classCtx ? `_m.cassign(${base}, ${path}, ${value}, ${this.ctxLit()}${this.making ? ", True" : ""})` : `_m.assign(${base}, ${path}, ${value})`;
  }

  isVar(name: string, scope: Scope) {
    return scope.vars.has(name);
  }

  /** whether e names a function's or an anonymous function's own variable, which may have no value (_m.Undef) */
  isLocal(e: Expr, scope: Scope): e is Extract<Expr, { k: "id" }> {
    return e.k === "id" && !!(scope.fn || scope.anon) && this.isVar(e.name, scope) && !this.held(e.name, scope) && !scope.caps?.has(e.name);
  }

  /** whether a name is a function of this file that its code can call directly: a local function, or a nested one */
  isFn(name: string, scope: Scope) {
    if (this.imported(name, scope)) return false;
    return this.fnNames.has(name) || !!scope.nfns?.has(name);
  }

  /** whether an import statement of this code names the function itself, so it comes before the file's functions */
  imported(name: string, scope: Scope): boolean {
    return importsName(name, scope.imports ?? (scope.fn ? undefined : this.topImports));
  }

  /** whether py, the Python name of `name`, is a variable of the workspace: not a function there where one is another
   * file's (in a script file) or may come after an import */
  inWs(py: string, name: string, scope: Scope): string {
    if (!this.fileFns && !this.cell && !this.imported(name, scope)) return inWorkspace(py);
    return `(${JSON.stringify(py)} in globals() and _m.wsvar(${py}))`;
  }

  /** the variables of scope by name, for the functions given the workspace */
  wsNames(scope: Scope): string {
    return scope.dyn ? "_m.ev().names(_cw)" : scope.fn ? "locals()" : "globals()";
  }

  /** whether a variable is global or persistent: its value is kept in the runtime, where other calls change it too */
  held(name: string, scope: Scope): boolean {
    return scope.globals.has(name) || scope.persistents.has(name);
  }

  /** a variable's value where it is read: a global's or a persistent one's
   * from the shared registry at that point, since any call (even earlier in
   * the same expression; for a persistent one, a recursive call) may have
   * changed it, as MATLAB's global page says */
  varRead(name: string, scope: Scope): string {
    return this.heldRead(name, scope, "get");
  }

  private heldRead(name: string, scope: Scope, how: "get" | "own"): string {
    const n = JSON.stringify(name), key = scope.persistents.get(name);
    return scope.globals.has(name) ? `_m.global_${how}(${n})` : key !== undefined ? `_m.persistent_${how}(${key}, ${n})` : pyName(name);
  }

  /** a variable's value where an assignment changes it in place: a global's or a
   * persistent one's not still an argument (_m.global_own) */
  ownedRead(name: string, scope: Scope): string {
    return this.heldRead(name, scope, "own");
  }

  /** the private-folder argument of a lookup at run time (_m.fn, _m.handle), "" for code in no file */
  pvArg(): string {
    return this.pv ? `, pv=${this.pv}` : "";
  }

  /** the code's import list as Python */
  impLit(scope: Scope): string {
    return scope.imports ? `(${scope.imports.map((i) => JSON.stringify(i)).join(", ")},)` : "None";
  }

  /** a captured name's or a handle's lookup (_m.capf, _m.handle): the code's import list, or at the top level the
   * workspace's (import statements there are run, _m._base_imports); and in a path file, file=True, as fnf */
  capImp(scope: Scope): string {
    const file = this.fileFns ? ", file=True" : "";
    // (top=True only in the program's own file, whose import statements run into the workspace's list: a script
    // file it calls has its own imports, its statements' import list, never the caller's, Codex narrow on #18631)
    return (scope.imports ? `, imports=${this.impLit(scope)}` : scope.fn || !this.ownTop ? "" : ", top=True") + file;
  }

  /** a name an anonymous function captured: a value, or a function (_m.capf) */
  capt(name: string, scope: Scope): string {
    const py = pyName(name);
    if (EVAL_FNS.has(name)) return `(${this.evalFn(name, scope)} if ${py} is _m.NOVAR else ${py})`;
    return `_m.capf(${py}, ${JSON.stringify(name)}${this.pvArg()}${this.capImp(scope)})`;
  }

  /** f(args) with f found when the code runs (base). Where f takes a function's name as text and this code's scope
   * decides which function that is (imports, a private folder, a path file's own functions), the name is resolved as
   * @name is here, the file's local functions included */
  callR(name: string, args: Expr[], base: string, nargout: string, scope: Scope, frame: Frame): string {
    // (in a function the name is surely a function's, so an end is not in an index of it)
    const list = this.argList(args, scope, false, scope.fn && !scope.dyn && !scope.caps?.has(name) ? undefined : frame);
    if (NAMES_AFTER.has(name)) return `_m._matlab_fn.named(${list}, ${base}, ${nargout}, [${this.argNames(args, scope)}])`;
    const k = args[0]?.k;
    const scoped = this.nameScope(scope);
    if (!TAKES_NAME.has(name) || !args.length || k === "handle" || k === "anon" || !scoped) return `_m.paren_r(${list}, ${base}, ${nargout})`;
    return `_m.paren_n(${list}, ${base}, ${nargout}, ${scoped})`;
  }

  /** what resolves a function's name given as text as this code does (_m.paren_n's scope), null where that is no
   * different from any other code */
  nameScope(scope: Scope): string | null {
    if (!(this.fileFns || this.pv || scope.imports || this.ownTop)) return null;
    // (_m.handle's arguments, in order; one constant, so a call given a handle pays almost nothing for them)
    const scoped = `${this.classCtx ? this.ctxLit() : "None"}, ${this.pv ?? "None"}, ${this.impLit(scope)}, ${!scope.imports && !scope.fn && this.ownTop ? "True" : "False"}, ${this.fileFns ? "True" : "False"}`;
    const own = this.fnNames.size ? `(${[...this.fnNames].map((n) => JSON.stringify(n)).join(", ")},)` : "()";
    return `(${scoped}, ${own})`;
  }

  /** a call of builtin, with what its built-in functions read of the code that calls them: the counts of the function
   * it is in, its variables, its file and how it resolves names. f: the function builtin, as looked up here; what only
   * some built-in functions need is given for those, or where the name isn't written out */
  builtinCall(f: string, args: Expr[], scope: Scope): string {
    const a = args[0], name = a?.k === "str" ? a.v : null;
    const kw = [this.classCtx ? this.ctxLit() : "None", scope.fn || this.evalInFn ? "(_a, _nargout)" : "None"];
    if (name === null || name === "mfilename") kw.push(`mfile=_m.mfilename_in(${this.mfile}, pv=False)`);
    if (name === null || WORKSPACE_FNS.has(name)) kw.push(`ns=${this.wsNames(scope)}${wsDecl(name ?? "whos", scope).replace(", ", ", decl=")}`);
    const names = name === null || TAKES_NAME.has(name) ? this.nameScope(scope) : null;
    if (names) kw.push(`names=${names}, own=globals()`);
    return `_m.builtin_in(${f}, ${kw.join(", ")})`;
  }

  /** the variable each argument is, "" for an expression; none from a comma-separated list on, whose length only the
   * run knows (inputname's page) */
  argNames(args: Expr[], scope: Scope): string {
    const cut = args.findIndex((a) => (a.k === "index" && a.brace) || a.k === "field" || a.k === "dynfield");
    return (cut < 0 ? args : args.slice(0, cut)).map((a) => (a.k === "id" && this.isVar(a.name, scope) ? JSON.stringify(a.name) : '""')).join(", ");
  }

  /** import where it is not a statement importsOf read, in a function or a script file: the code's own list, never the
   * workspace's */
  importCall(name: string, args: Expr[], nargout: string, scope: Scope): string | null {
    if (name !== "import" || this.isFn(name, scope) || !(scope.fn || this.inScriptFile)) return null;
    return `_m.import_own(${this.argList(args, scope)}, ${this.impLit(scope)}, ${nargout})`;
  }

  /** a name that is not a known variable: the value it names when the code runs */
  lookup(name: string, scope: Scope): string {
    const sup = name.indexOf("@");
    if (sup > 0) {
      // (obj@Super in the constructor whose object obj is, else method@Super)
      const v = name.slice(0, sup), own = this.classCtx && scope.fn && v === this.selfVar;
      if (!this.classCtx) throw new MatlabSyntaxError(`${name}: a superclass is called only in a class's methods`, 1, 1);
      return `_m._cd().super_(${this.ctxLit()}, ${JSON.stringify(v)}, ${JSON.stringify(name.slice(sup + 1))}, ${own ? pyName(v) : "None"})`;
    }
    const code = this.lookupFn(name, scope);
    if (!scope.dyn || EVAL_FNS.has(name)) return code;
    const [none, value] = this.dynName(name, code, scope);
    return `(${code} if ${none} else ${value})`;
  }

  private lookupFn(name: string, scope: Scope): string {
    const imported = this.imported(name, scope);
    const nf = imported ? undefined : scope.nfns?.get(name);
    if (nf) return nf;
    if (!imported && this.fnNames.has(name)) return pyName(name);
    const imp = scope.imports ? `, ${scope.fn || this.evalInFn ? "False" : "True"}, ${this.impLit(scope)}` : "";
    // (mfilename: the file this code is in, known here, never the caller's)
    // (in a function, top=False: a script mfilename.m on the path is refused there, as any script named in a function)
    const found = EVAL_FNS.has(name) && !imported ? this.evalFn(name, scope) : name === "mfilename" && !imported ? `_m.mfilename_in(${this.mfile}${scope.fn ? ", top=False" : ""}${this.pvArg()})` : null;
    // (in a class's methods, resolution knows the class: a private method dispatches there, and only there)
    // (nargin and nargout, where they are called, nargin() or nargin;, and narginchk and nargoutchk read the counts of
    // the function they are in: _m.counted)
    const counts = (f: string) => (scope.fn || this.evalInFn) && /^narg(in|out)(chk)?$/.test(name) ? `_m.counted(${f}, _a, _nargout)` : f;
    if (scope.fn && this.classCtx && !found) {
      const imps = this.impLit(scope);
      return counts(`_m.${this.fileFns ? "fnf" : "fn"}(${JSON.stringify(name)}, False, ${imps}, ${this.ctxLit()}${this.pvArg()})`);
    }
    if (scope.fn) return found ?? counts(`_m.${this.fileFns ? "fnf" : "fn"}(${JSON.stringify(name)}${imp}${this.pvArg()})`);
    const py = pyName(name);
    // (True: named at the top level, where a script found on the path can run)
    return `(${py} if ${this.inWs(py, name, scope)} else ${found ?? counts(`_m.${this.fileFns ? "fnf" : "fn"}(${JSON.stringify(name)}${imp || `, ${this.topLit}`}${this.pvArg()})`)})`;
  }

  // -------- expressions
  /** a binary operator, or a chain of them down the left spine (a + b - c ...), in a loop: up to CHAIN_FLAT
   * operators nested as each operator's call (unchanged Python); a longer chain as one flat tuple of steps,
   * ((_ch := a), (_ch := plus(_ch, b)), ...)[-1], evaluated left to right as MATLAB does, so neither this emitter nor
   * the Python compiler nests once per operator.  Each step reads _ch before it evaluates its right operand, so a
   * chain inside a right operand, which sets _ch too, leaves the outer step's value alone. */
  binExpr(e: BinExpr, scope: Scope, inCond = false): string {
    const spine: BinExpr[] = [];
    let x: Expr = e;
    // (inCond: in a condition, whose & and | condValue gives)
    while (x.k === "bin" && !(inCond && (x.op === "&" || x.op === "|"))) { spine.push(x); x = x.l; }
    const logical = (n: BinExpr) => n.op === "&&" || n.op === "||";
    const operand = (a: Expr) => (inCond ? this.condValue(a, scope) : this.one(a, scope));
    const step = (n: BinExpr, l: string) => {
      const r = logical(n) ? operand(n.r) : this.one(n.r, scope);
      if (n.op === "&&") return `(_m.sc(${l}) and _m.sc(${r}))`;
      if (n.op === "||") return `(_m.sc(${l}) or _m.sc(${r}))`;
      return `_m.${OP_FN[n.op]}(${l}, ${r})`;
    };
    const first = logical(spine[spine.length - 1]) ? operand(x) : this.one(x, scope);
    if (spine.length <= CHAIN_FLAT) {
      let s = first;
      for (let i = spine.length - 1; i >= 0; i--) s = step(spine[i], s);
      return s;
    }
    const parts = [`(_ch := ${first})`];
    for (let i = spine.length - 1; i >= 0; i--) parts.push(`(_ch := ${step(spine[i], "_ch")})`);
    return `(${parts.join(", ")},)[-1]`;
  }

  /** e where only one value is allowed: an operand of an operator or of a colon, a condition, or what for, switch and
   * case take. MATLAB's comma-separated-lists page: these cannot be lists, so c{...} or s.f with several values is an
   * error, not its first value; a method of an object array is not a list */
  one(e: Expr, scope: Scope): string {
    return this.expr(e, scope, "one");
  }

  /** isBase: e is the base of a further index; "one": see one() */
  expr(e: Expr, scope: Scope, isBase: boolean | "one" = false): string {
    const suffix = isBase === "one" ? "_one" : isBase ? "_b" : "";
    switch (e.k) {
      case "num": return numLit(e.v);
      case "str": return e.kw ? `_m.Str(_m.Kw(${JSON.stringify(e.v)}))` : e.dq ? `_m.Str(${JSON.stringify(e.v)})` : `_m.Char(${JSON.stringify(e.v)})`;
      case "id": {
        if (scope.caps?.has(e.name)) return `_m.val(${this.capt(e.name, scope)})`;
        if (this.isVar(e.name, scope)) {
          // (at the top level, a variable that clear removed: the function of that name
          // again, as MATLAB's, so upper = 7; clear; upper('abc') works)
          if (this.mayClear && !scope.fn && !scope.anon && !this.held(e.name, scope) && !this.isFn(e.name, scope)) {
            const py = pyName(e.name);
            return `(${py} if ${this.inWs(py, e.name, scope)} else _m.val(_m.${this.fileFns ? "fnf" : "fn"}(${JSON.stringify(e.name)}, ${this.topLit}${this.pvArg()})))`;
          }
          return this.varRead(e.name, scope);
        }
        if (e.name === "nargin" && (scope.fn || this.evalInFn)) return "_m.nargs(_a)";
        if (e.name === "nargout" && (scope.fn || this.evalInFn)) return "_m.nargs(_nargout)";
        if (WORKSPACE_FNS.has(e.name) && !this.isFn(e.name, scope) && !this.imported(e.name, scope)) return `_m.ws_call(${JSON.stringify(e.name)}, ${this.wsNames(scope)}, [], 1${wsDecl(e.name, scope)}${this.pvArg()})`;
        return this.importCall(e.name, [], "1", scope) ?? `_m.val(${this.lookup(e.name, scope)})`;
      }
      case "end": {
        // (an end whose index may be a function call: the enclosing indexes, tried in turn
        // when the code runs, up to the first whose base is surely a value)
        const own = `${e.frame.code}, ${this.endAt(e.frame, e.pos)}`;
        if (!e.frame.fn || !e.outer.length) return `_m.end(${own})`;
        const rest: string[] = [];
        for (const o of e.outer) {
          if (!o.frame.code) break;
          rest.push(`lambda: ${o.frame.code}, ${this.endAt(o.frame, o.pos)}`);
          if (!o.frame.fn) break;
        }
        if (!rest.length) return `_m.end(${own})`;
        return `_m.end_chain(${own}, ${rest.join(", ")})`;
      }
      case "colon": return "_m.COLON";
      case "bin": return this.binExpr(e, scope);
      case "un": {
        const a = this.one(e.e, scope);
        if (e.op === "-") return e.e.k === "num" ? `(-${a})` : `_m.uminus(${a})`;
        if (e.op === "+") return `_m.uplus(${a})`;
        return `_m.not_(${a})`;
      }
      case "post": return `_m.${e.op === "'" ? "ctranspose" : "transpose"}(${this.one(e.e, scope)}${this.ctxArg()})`;
      case "range": return e.step ? `_m.colon(${this.one(e.a, scope)}, ${this.one(e.step, scope)}, ${this.one(e.b, scope)})` : `_m.colon(${this.one(e.a, scope)}, ${this.one(e.b, scope)})`;
      case "index":
        if (e.brace) {
          const base = this.onceBase(e.frame, this.expr(e.e, scope, true));
          return `_m.brace${suffix}(${base}, ${this.argList(e.args, scope, false, e.frame)}${this.braceCtx()})`;
        }
        // (the base of a further index: nargout True, _m.paren)
        return this.indexExpr(e, scope, isBase === true ? "True" : "1");
      case "field": {
        // (a chain on a top-level variable clear may have removed: the variable's chain while it exists, read as any
        // variable's; else the name's, whose member is called when named alone; one of the two runs)
        let root: Expr = e.e;
        while (root.k === "field") root = root.e;
        if (root.k === "id" && this.clearRoot === null && this.clearable(root.name, scope)) {
          const py = pyName(root.name);
          this.clearRoot = "var";
          const asVar = this.expr(e, scope, isBase);
          this.clearRoot = "fn";
          const asName = this.expr(e, scope, isBase);
          this.clearRoot = null;
          return `(${asVar} if ${this.inWs(py, root.name, scope)} else ${asName})`;
        }
        const f = this.classCtx ? `_m.${isBase === "one" ? "" : "c"}field${suffix}(${this.fieldBase(e.e, scope)}, ${JSON.stringify(e.name)}, ${this.ctxLit()})` : `_m.field${suffix}(${this.fieldBase(e.e, scope)}, ${JSON.stringify(e.name)})`;
        // (a class's static method named alone is called: uint8.empty; and a namespace's function or class, at any depth:
        // aa.bb.Name constructs, as aa.bb.Name() does)
        return this.clearRoot !== "var" && this.chainOnName(e, scope) ? `_m.val(${f})` : f;
      }
      case "dynfield": return `_m.${this.classCtx && isBase !== "one" ? "c" : ""}field${suffix}(${this.fieldBase(e.e, scope)}, _m.fieldname(${this.expr(e.name, scope)})${this.ctxArg()})`;
      case "matrix": {
        return this.matrix(e, scope);
      }
      case "anon": return this.anon(e, scope);
      case "handle": {
        if (e.name[0] === "?") return `_m._B["meta.class.fromName"].call(1, [_m.Char(${JSON.stringify(e.name.slice(1))})])`;
        if (this.isFn(e.name, scope)) return `_m.Handle(${this.lookup(e.name, scope)}, ${JSON.stringify(e.name)})`;
        // (a handle made in a class's methods resolves with the class's access)
        // (beside a private folder, with the code's imports, which come before the private folder's functions)
        const himp = this.capImp(scope);
        // (@obj.method, obj a variable: the method of the object it holds now)
        const root = e.name.split(".")[0];
        if (root !== e.name && this.isVar(root, scope) && !scope.caps?.has(root) && !scope.anon && !this.clearable(root, scope))
          return `_m._cd().method_handle(${this.varRead(root, scope)}, ${JSON.stringify(e.name)}, ${this.classCtx ? this.ctxLit() : "None"})`;
        return this.classCtx ? `_m.handle(${JSON.stringify(e.name)}, ${this.ctxLit()}${this.pvArg()}${himp})` : `_m.handle(${JSON.stringify(e.name)}${this.pvArg()}${himp})`;
      }
    }
  }

  /** [...] or {...}; keep: the old value of the variable [...] is assigned to, when it is one of the parts (growsSelf) */
  matrix(e: Extract<Expr, { k: "matrix" }>, scope: Scope, keep = ""): string {
    if (e.cell) return `_m.cell_lit([${e.rows.map((r) => this.argList(r, scope)).join(", ")}])`;
    const parts = e.rows.reduce((n, r) => n + r.length, 0);
    if (parts === 0 && !e.rows.length) return "_m.hcat([])";
    // (a cell literal joined to other parts is copied there, not when it is made)
    const rows = e.rows.map((r) => this.argList(r, scope, parts > 1));
    const ctx = this.ctxArg("ctx=");
    if (rows.length === 1) return `_m.hcat(${rows[0]}${keep && `, True, ${keep}`}${ctx})`;
    // (the rows stay complex until vcat joins them, which makes the whole literal real when no
    // imaginary part is nonzero, as Octave does)
    return `_m.vcat([${rows.map((r) => `_m.hcat(${r}, False${ctx})`).join(", ")}]${keep && `, ${keep}`}${ctx})`;
  }

  /** what `.name` applies to: a name that is not a variable is the function
   * itself (uint8.empty, a class's static method; or f.x, f called first) */
  fieldBase(e: Expr, scope: Scope): string {
    if (e.k === "id" && !this.isVar(e.name, scope) && !(scope.caps?.has(e.name)) && !((scope.fn || this.evalInFn) && (e.name === "nargin" || e.name === "nargout"))) return this.lookup(e.name, scope);
    // (a name an anonymous function captured, before a dot: its value, or the function it names, uncalled, which
    // field() calls unless it is a class, Name.x a static member, never an object made)
    if (e.k === "id" && scope.caps?.has(e.name)) return this.capt(e.name, scope);
    // (at the top level, a variable that clear may have removed: the function or namespace of that name again)
    if (e.k === "id" && this.clearable(e.name, scope)) {
      const py = pyName(e.name);
      if (this.clearRoot === "var") return py;
      if (this.clearRoot === "fn") return `_m.${this.fileFns ? "fnf" : "fn"}(${JSON.stringify(e.name)}, ${this.topLit}${this.pvArg()})`;
      return `(${py} if ${this.inWs(py, e.name, scope)} else _m.${this.fileFns ? "fnf" : "fn"}(${JSON.stringify(e.name)}, ${this.topLit}${this.pvArg()}))`;
    }
    // (a chain on a name that is not a variable, a.b.c: each step dot-indexes the one before, so a namespace's
    // namespace, a.b, is indexed, not called)
    if (e.k === "field" && this.chainOnName(e, scope)) return `_m.field_b(${this.fieldBase(e.e, scope)}, ${JSON.stringify(e.name)})`;
    return this.expr(e, scope, true);
  }

  /** whether a field chain (a.b.c) starts at a name that may not be a variable when it runs: not a variable here, one an
   * anonymous function captured (a value, or a function), or a top-level variable clear may have removed; then the
   * chain may name a namespace's function or class, which is called when named alone */
  chainOnName(e: Expr, scope: Scope): boolean {
    while (e.k === "field") e = e.e;
    return e.k === "id" && (!this.isVar(e.name, scope) || !!scope.caps?.has(e.name) || this.clearable(e.name, scope));
  }

  /** a top-level variable that clear may have removed (mayClear), whose name is then the function's again */
  clearable(name: string, scope: Scope): boolean {
    return this.mayClear && !scope.fn && !scope.anon && !this.held(name, scope) && !this.isFn(name, scope) && this.isVar(name, scope);
  }

  /** a function's variable after clear: with no value, and marked where that makes a command of its name again */
  private cleared(name: string): string {
    return `_m.${PATH_COMMANDS.has(name) ? "cleared" : "Undef"}(${JSON.stringify(name)})`;
  }

  /** x(args): indexing a variable, or calling a function, with nargout */
  indexExpr(e: Extract<Expr, { k: "index" }>, scope: Scope, nargout: string): string {
    let base: string;
    const f = e.e;
    if (f.k === "id" && !this.isVar(f.name, scope)) {
      // (int64 or uint64 of an integer literal: its exact value, as MATLAB converts it
      // without going through a double: int64(-72057594035891654))
      if ((f.name === "int64" || f.name === "uint64") && !this.isFn(f.name, scope) && !this.imported(f.name, scope) && e.args.length === 1) {
        let a = e.args[0], neg = false;
        if (a.k === "un" && a.op === "-") { neg = true; a = a.e; }
        if (a.k === "num" && /^\d+$/.test(a.v)) {
          e.frame.code = "_m.UNDEF";
          return `_m.declit(${JSON.stringify((neg ? "-" : "") + a.v)}, ${JSON.stringify(f.name)}${this.pvArg()})`;
        }
      }
      // a function call (or a workspace variable, at the top level)
      if (WORKSPACE_FNS.has(f.name) && !this.isFn(f.name, scope) && !this.imported(f.name, scope)) {
        // (clear inside a function: a function's variables are Python locals, which
        // locals() cannot delete, so the names chosen become undefined again here: the
        // names given literally at compile time, the rest at run time)
        if ((scope.dyn || this.evalInFn || this.evalCtx?.startsWith('("anon"')) && (f.name === "clear" || f.name === "clearvars")) {
          // (a function's workspace that text may change, or its text itself: chosen at run time)
          e.frame.code = "_m.UNDEF";
          const prot = JSON.stringify([...new Set([...scope.globals, ...scope.persistents.keys()])]);
          return `_m.ev().clear(${JSON.stringify(f.name)}, ${scope.dyn ? "_cw" : "None"}, globals(), ${this.argList(e.args, scope)}, ${nargout}, ${prot}${this.pvArg()})`;
        }
        if (scope.fn && (f.name === "clear" || f.name === "clearvars")) {
          // (a program's own clear.m or clearvars.m on the path comes before the built-in: called, at run time, with
          // the variables left alone, Codex train review on #12160)
          const lowered = ((): string => {
            const lit = e.args.every((a) => a.k === "str" && /^[A-Za-z]\w*$/.test(a.v));
            const words = e.args.map((a) => (a as Extract<Expr, { k: "str" }>).v);
            const own = (ns: string[]) => ns.filter((n) => scope.vars.has(n) && !this.held(n, scope));
            const undef = (ns: string[]) => `[${ns.map((n) => `(${pyName(n)} := ${this.cleared(n)})`).join(", ")}]`;
            // (clear's ItemType words, which clearvars doesn't have: its arguments are names)
            const kw = f.name === "clear" && lit ? words.filter((w) => CLEAR_ITEMTYPES.has(w)) : [];
            // (the function's globals and persistents, which these lowerings can't unlink)
            const prot = [...new Set([...scope.globals, ...scope.persistents.keys()])];
            const touchesProt = prot.length > 0 && (!words.length || kw.length > 0 || words.some((w) => prot.includes(w)));
            if (lit && !touchesProt && !(kw.length && (words.length > 1 || kw[0] === "global"))) {
              const everything = own([...scope.vars]);
              e.frame.code = "_m.UNDEF";
              // (clear NAME of a function, and clear functions, all, classes and java, clear functions too, so their
              // persistent variables start again; a name that is a variable here is the variable)
              const fns = f.name === "clear" ? (kw.length ? kw : words.filter((w) => !scope.vars.has(w))) : [];
              const forget = fns.length ? `_m.clear_functions(${JSON.stringify(fns)}${this.pvArg()}${kw.length ? ", kw=True" : ""})` : null;
              if (!words.length) return everything.length ? `(${undef(everything)} and _m.NOVAL)` : "_m.NOVAL";
              if (kw.length) {
                // (clear WORD alone: the keyword, unless a variable of that name exists,
                // which is then the one cleared, as MATLAB's clear page says; whether it
                // exists is known only at run time)
                const w = kw[0];
                const asKeyword = CLEAR_VARIABLE_ITEMTYPES.has(w) && everything.length ? `(${undef(everything)}, ${forget})[-1]` : forget!;
                if (!own([w]).length) return asKeyword;
                return `(${undef([w])} and _m.NOVAL if not _m._is_a(${pyName(w)}, _m.Undef) else ${asKeyword})`;
              }
              const named = own(words);
              if (forget) return named.length ? `(${undef(named)}, ${forget})[-1]` : forget;
              return named.length ? `(${undef(named)} and _m.NOVAL)` : "_m.NOVAL";
            }
            // (anything else, patterns, computed names, -except, -regexp: chosen at run
            // time from the function's variables that hold a value, by the same rules as at
            // the top level (_m.clear_select), and those made undefined; a global or
            // persistent chosen is refused there)
            const cands = own([...scope.vars]);
            const cs = this.fresh("_cs");
            const pairs = cands.map((n) => `(${JSON.stringify(n)}, ${pyName(n)})`).join(", ");
            const defd = cands.length ? `[_n for _n, _v in (${pairs}${cands.length === 1 ? "," : ""}) if not _m._is_a(_v, _m.Undef)]` : "[]";
            const sel = `_m.clear_select(${JSON.stringify(f.name)}, ${this.argList(e.args, scope)}, ${defd}, ${JSON.stringify(prot)}, fns=True${this.pvArg()})`;
            e.frame.code = "_m.UNDEF";
            const each = cands.map((n) => `((${pyName(n)} := ${this.cleared(n)}) if ${JSON.stringify(n)} in ${cs} else None)`);
            return `(${cs} := ${sel}, ${each.length ? each.join(", ") + ", " : ""}_m.NOVAL)[-1]`;
          })();
          const own = `_m.ws_call(${JSON.stringify(f.name)}, locals(), ${this.argList(e.args, scope)}, ${nargout}${this.pvArg()})`;
          return `(${own} if _m.ws_own(${JSON.stringify(f.name)}${this.pvArg()}) is not None else ${lowered})`;
        }
        const ns = this.wsNames(scope);
        // (clear import in a script file: an error, as in a function, never the caller's list cleared)
        const a0 = e.args[0];
        if (f.name === "clear" && this.inScriptFile && e.args.length === 1 && a0.k === "str" && a0.v === "import" && !this.isVar("import", scope)) return `_m.clear_functions(["import"], kw=True)`;
        e.frame.code = "_m.UNDEF";
        return `_m.ws_call(${JSON.stringify(f.name)}, ${ns}, ${this.argList(e.args, scope)}, ${nargout}${wsDecl(f.name, scope)}${this.pvArg()}${this.cell && f.name === "clear" ? ", prompt=True" : ""})`;
      }
      const imp = this.importCall(f.name, e.args, nargout, scope);
      if (imp) return imp;
      base = this.lookup(f.name, scope);
      e.frame.fn = true;
      // (a function named, not the file's own: resolved after its arguments are evaluated, as MATLAB picks it by
      // their classes, so a class first used in them dispatches its method)
      // (an end in them, x(min(end, 5)), reads the call's frame: its code is the lookup itself)
      if (!this.isFn(f.name, scope)) {
        e.frame.code = base;
        // (display(X) and celldisp(X) of a variable show its name)
        const shown = (f.name === "display" || f.name === "celldisp") && e.args.length === 1 ? e.args[0] : undefined;
        if (shown?.k === "id" && this.isVar(shown.name, scope)) base = `_m.display_as(${base}, ${JSON.stringify(shown.name)})`;
        // (maskedPattern(X) and namedPattern(X) of a variable take its name)
        const x = (f.name === "maskedPattern" || f.name === "namedPattern") && e.args.length === 1 ? e.args[0] : undefined;
        if (x?.k === "id" && this.isVar(x.name, scope)) base = `_m.name_as(${base}, ${JSON.stringify(x.name)})`;
        if (f.name === "builtin") base = this.builtinCall(base, e.args, scope);
        return this.callR(f.name, e.args, base, nargout, scope, e.frame);
      }
    } else if (f.k === "id" && scope.caps?.has(f.name)) {
      base = this.capt(f.name, scope);
      e.frame.fn = true;
      // (as a named function's call above: its arguments first)
      e.frame.code = base;
      const shown = f.name === "celldisp" && e.args.length === 1 ? e.args[0] : undefined;
      if (shown?.k === "id" && this.isVar(shown.name, scope)) base = `_m.display_as(${base}, ${JSON.stringify(shown.name)})`;
      if (f.name === "builtin") base = this.builtinCall(base, e.args, scope);
      return this.callR(f.name, e.args, base, nargout, scope, e.frame);
    }
    // (at the top level, x(args) after clear x is the function x again)
    else if (f.k === "id" && this.mayClear && !scope.fn && !scope.anon && !this.held(f.name, scope) && !this.isFn(f.name, scope)) {
      base = this.lookup(f.name, scope);
      e.frame.fn = true;
    }
    // (x.name(args): the member itself, a method uncalled, which the arguments then call; a property indexed)
    else if (f.k === "dynfield") base = `_m.mfield(${this.fieldBase(f.e, scope)}, _m.fieldname(${this.expr(f.name, scope)}), ${this.classCtx ? this.ctxLit() : "None"})`;
    else if (f.k === "field") base = `_m.mfield(${this.fieldBase(f.e, scope)}, ${JSON.stringify(f.name)}, ${this.classCtx ? this.ctxLit() : "None"})`;
    else base = this.expr(f, scope, true);
    base = this.onceBase(e.frame, base);
    if (this.classCtx && this.ownIndex) return `_m._cd().paren(${base}, ${this.argList(e.args, scope, false, e.frame)}, ${nargout}${this.ctxArg()})`;
    return `_m.paren(${base}, ${this.argList(e.args, scope, false, e.frame)}, ${nargout})`;
  }

  /** an index's base as the code that makes it: when an end refers to the index and the
   * base is computed (s(k).a, c{k}), it is made once, into a temporary, before the
   * arguments, which read the temporary (s(tick()).a(min(end, 5)) calls tick once) */
  onceBase(frame: Frame, base: string): string {
    if (!frame.used || /^[A-Za-z_][A-Za-z0-9_]*$/.test(base)) {
      frame.code = base;
      return base;
    }
    const t = this.fresh("_b");
    frame.code = t;
    return `(${t} := ${base})`;
  }

  /** the place of an end's argument (from 0) and the number of arguments, of the index f: as written, or, with
   * comma-separated lists among them, with each list's number of values, counted when the code runs */
  endAt(f: Frame, pos: number): string {
    if (!f.lists) return `${pos}, ${f.n}`;
    // (in a list itself, whose own length can't be known yet: counted as one value; where another list's can't be known
    // either, as that is evaluated after this one, a refusal)
    if (f.asked !== undefined && f.at! > f.asked && f.lists[f.at!] && (f.lists[f.asked] || f.lists.some((t, k) => t && k > f.at!))) return `_m._cd().end_unclear(), ${f.n}`;
    f.asked ??= f.at!;
    const count = (ls: (string | null)[]) => {
      const lens = ls.flatMap((t, k) => (t && k !== f.at ? [`_m._n_values(${t})`] : []));
      return [...(lens.length < ls.length || !ls.length ? [`${ls.length - lens.length}`] : []), ...lens].join(" + ");
    };
    return `${count(f.lists.slice(0, pos))}, ${count(f.lists)}`;
  }

  /** arguments (or elements): c{:} and s.f expand to their values. frame: of an index whose ends they may have; each end
   * is given its place among the expanded arguments (endAt), for which the lists after the first end are evaluated
   * before it */
  argList(args: Expr[], scope: Scope, joined = false, frame?: Frame): string {
    const isList = (a: Expr) => (a.k === "index" && a.brace) || a.k === "field" || a.k === "dynfield";
    if (frame) {
      frame.lists = frame.used && args.some(isList) ? args.map((a) => (isList(a) ? this.fresh("_e") : null)) : undefined;
      frame.asked = undefined;
    }
    const lists = frame?.lists;
    // (a variable is read before the arguments after it run: with no value it is an error there, not after them. Those
    // that run nothing of the program's need no check here, as the call checks its arguments)
    let runs = -1;
    args.forEach((a, k) => { if (!(["num", "str", "colon", "handle", "end"].includes(a.k) || (a.k === "id" && this.isVar(a.name, scope)))) runs = k; });
    const parts = args.map((a, k) => {
      if (lists) frame!.at = k;
      if (k < runs && this.isLocal(a, scope)) return `_m.given(${this.expr(a, scope)})`;
      if (joined && a.k === "matrix" && a.cell) return `_m.cell_lit([${a.rows.map((r) => this.argList(r, scope)).join(", ")}], False)`;
      if (isList(a)) return `*${this.csList(a, scope)}`;
      return this.expr(a, scope);
    });
    const first = frame?.asked;
    if (lists && first !== undefined) {
      const before: string[] = [];
      lists.forEach((t, k) => {
        if (!t) return;
        const kept = `(${t} := ${parts[k].slice(1)})`;
        if (k > first) before.push(kept);
        parts[k] = k > first ? `*${t}` : `*${kept}`;
      });
      if (before.length) parts[first] = lists[first] ? `*(${before.join(", ")}, ${parts[first].slice(1)})[-1]` : `(${before.join(", ")}, ${parts[first]})[-1]`;
    }
    return `[${parts.join(", ")}]`;
  }

  /** the values of c{...} or s.f as a list (a comma-separated list; stmt: a statement by itself) */
  csList(a: Expr, scope: Scope, stmt = false): string {
    const s = stmt ? "st" : "cs";
    if (a.k === "index" && a.brace) {
      const base = this.onceBase(a.frame, this.expr(a.e, scope, true));
      return `_m.brace_${s}(${base}, ${this.argList(a.args, scope, false, a.frame)}${this.braceCtx()})`;
    }
    // (in a class's methods, with its access)
    const ctx = this.classCtx ? `, ${this.ctxLit()}` : "";
    if (a.k === "field") return `_m.field_${s}(${this.fieldBase(a.e, scope)}, ${JSON.stringify(a.name)}${ctx})`;
    if (a.k === "dynfield") return `_m.field_${s}(${this.fieldBase(a.e, scope)}, _m.fieldname(${this.expr(a.name, scope)})${ctx})`;
    return `[${this.expr(a, scope)}]`;
  }

  anon(e: Extract<Expr, { k: "anon" }>, scope: Scope): string {
    // the body sees its parameters, and the values variables have now
    const inner: Scope = { fn: scope.fn, vars: new Set(e.params.filter((p) => p !== "~")), globals: new Set(), persistents: new Map(), caps: new Set(), anon: true, imports: scope.imports, nfns: scope.nfns };
    const captured: string[] = [];
    const free = new Set<string>();
    freeNames(e.body, free);
    for (const n of free) {
      if (inner.vars.has(n)) continue;
      if (this.isVar(n, scope) && !this.clearable(n, scope)) {
        // (a global's value now, from the registry: the anonymous function
        // keeps a snapshot, its own scope having no globals)
        captured.push(`${pyName(n)}=_m.cp(${this.varRead(n, scope)})`);
        inner.vars.add(n);
        // (an enclosing anonymous function's capture that may be a function (NOVAR): still one here)
        if (scope.caps?.has(n)) inner.caps!.add(n);
      } else if (!scope.fn && !this.isFn(n, scope)) {
        // (at the top level: a workspace variable now, else a function; also for a variable clear may have removed)
        captured.push(`${pyName(n)}=(_m.cp(${pyName(n)}) if ${this.inWs(pyName(n), n, scope)} else _m.NOVAR)`);
        inner.vars.add(n);
        inner.caps!.add(n);
      } else if (scope.dyn && !this.isFn(n, scope) && !EVAL_FNS.has(n) && !WORKSPACE_FNS.has(n) && !/^(narg(in|out)(chk)?|import|mfilename)$/.test(n)) {
        // (a variable that text has made, now, else a function)
        const [none, value] = this.dynName(n, this.lookupFn(n, scope), scope);
        captured.push(`${pyName(n)}=(_m.NOVAR if ${none} else _m.cp(${value}))`);
        inner.vars.add(n);
        inner.caps!.add(n);
      }
    }
    // (a call in the body gets the handle's nargout: [a, b] = f())
    const body = e.body.k === "index" && !e.body.brace ? this.indexExpr(e.body, inner, "_n") : this.valueExpr(e.body, inner);
    const rest = e.params[e.params.length - 1] === "varargin";
    const params = (rest ? e.params.slice(0, -1) : e.params).map((p, k) => (p === "~" ? `_u${k}=_m.UNDEF` : `${pyName(p)}=_m.UNDEF`));
    // (varargin: the arguments left, in a cell array)
    const sig = ["_n", ...params, ...(rest ? ["*varargin", ...captured] : captured.length ? ["*", ...captured] : [])].join(", ");
    const fn = rest ? `lambda ${sig}: (lambda varargin: ${body})(_m.varargin_(varargin, 0))` : `lambda ${sig}: ${body}`;
    return `_m.Anon(${fn}, ${JSON.stringify(unparse(e))}, ${rest ? "_m._math.inf" : e.params.length})`;
  }
}

/** whether e is a null literal, the right side that makes x(i) = e a deletion: [] (or [[]]) or '' */
function isNullLiteral(e: Expr): boolean {
  if (e.k === "str") return !e.dq && e.v === "";
  return e.k === "matrix" && !e.cell && (e.rows.length === 0 || (e.rows.length === 1 && e.rows[0].length === 1 && isNullLiteral(e.rows[0][0])));
}

/** the superclasses named in the calls obj@Super(...) of a constructor whose object is obj */
function superCalls(body: Stmt[], obj: string): string[] {
  const out = new Set<string>();
  let nested = 0;
  const walk = (x: unknown) => {
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (!x || typeof x !== "object") return;
    const e = x as { k?: string; name?: unknown };
    if (e.k === "id" && typeof e.name === "string" && e.name.startsWith(obj + "@")) {
      if (nested) throw new MatlabSyntaxError(`${e.name}: a superclass's constructor can't be called inside a loop, an if, a switch or a try`, (x as { line?: number }).line ?? 1, 1);
      out.add(e.name.slice(obj.length + 1));
    }
    for (const [k, v] of Object.entries(x)) if (k !== "frame" && k !== "token") walk(v);
  };
  for (const st of body) {
    nested = ["if", "for", "while", "switch", "try"].includes(st.k) ? 1 : 0;
    walk(st);
  }
  return [...out];
}

function freeNames(e: Expr, out: Set<string>) {
  switch (e.k) {
    // (method@Super is no variable)
    case "id": if (!e.name.includes("@")) out.add(e.name); break;
    case "bin": {
      // (down a chain's left spine in a loop, so a long a+b+c+... is never a deep recursion, then its operands left to
      // right, the leftmost first, as the recursive walk visited them: the captures' order is unchanged)
      const spine: BinExpr[] = [];
      let x: Expr = e;
      while (x.k === "bin") { spine.push(x); x = x.l; }
      freeNames(x, out);
      for (let i = spine.length - 1; i >= 0; i--) freeNames(spine[i].r, out);
      break;
    }
    case "un": case "post": freeNames(e.e, out); break;
    case "range": freeNames(e.a, out); if (e.step) freeNames(e.step, out); freeNames(e.b, out); break;
    case "index": freeNames(e.e, out); e.args.forEach((a) => freeNames(a, out)); break;
    case "field": freeNames(e.e, out); break;
    case "dynfield": freeNames(e.e, out); freeNames(e.name, out); break;
    case "matrix": e.rows.forEach((r) => r.forEach((a) => freeNames(a, out))); break;
    case "anon": {
      const inner = new Set<string>();
      freeNames(e.body, inner);
      for (const n of inner) if (!e.params.includes(n)) out.add(n);
      break;
    }
  }
}

function numLit(v: string): string {
  if (v.startsWith("int:")) {
    // (a hex or binary literal: the smallest unsigned type that holds it, or its suffix's type)
    const [, radix, digits, suffix] = v.split(":");
    const cls = suffix ? (suffix[0] === "u" ? "uint" : "int") + suffix.slice(1) : "";
    return `_m.intlit(${JSON.stringify(digits)}, ${radix}, ${JSON.stringify(cls)})`;
  }
  let imag = false;
  if (v.endsWith("i")) { imag = true; v = v.slice(0, -1); }
  if (v.startsWith(".")) v = "0" + v;
  if (v.endsWith(".")) v += "0";
  if (!/[.eE]/.test(v)) v += ".0";
  return imag ? `${v}j` : v;
}

// ------------------------------------------------------------------ unparsing (function handles' text)

const PREC: Record<string, number> = { "||": 1, "&&": 2, "|": 3, "&": 4, "==": 5, "~=": 5, "<": 5, "<=": 5, ">": 5, ">=": 5, ":": 6, "+": 7, "-": 7, "*": 8, "/": 8, "\\": 8, ".*": 8, "./": 8, ".\\": 8, "^": 10, ".^": 10 };

/** an expression as MATLAB writes it back (func2str: no spaces) */
export function unparse(e: Expr, prec = 0): string {
  const wrap = (s: string, p: number) => (p < prec ? `(${s})` : s);
  switch (e.k) {
    case "num": return e.v;
    case "str": return e.dq ? `"${e.v.replace(/"/g, '""')}"` : `'${e.v.replace(/'/g, "''")}'`;
    case "id": return e.name;
    case "end": return "end";
    case "colon": return ":";
    case "bin": {
      // (left-associative: a right operand of the same precedence keeps its parentheses.  A chain's left spine is
      // walked in a loop, each node wrapped as its parent asks, so a long a+b+c+... is never a deep recursion)
      const spine: BinExpr[] = [];
      let x: Expr = e;
      while (x.k === "bin") { spine.push(x); x = x.l; }
      let s = unparse(x, PREC[spine[spine.length - 1].op]);
      for (let i = spine.length - 1; i >= 0; i--) {
        const n = spine[i], p = PREC[n.op];
        s = `${s}${n.op}${unparse(n.r, p + 1)}`;
        if (p < (i === 0 ? prec : PREC[spine[i - 1].op])) s = `(${s})`;
      }
      return s;
    }
    case "un": return wrap(`${e.op}${unparse(e.e, 9)}`, 9);
    case "post": return wrap(`${unparse(e.e, 10)}${e.op}`, 10);
    case "range": return wrap(`${unparse(e.a, 7)}:${e.step ? unparse(e.step, 7) + ":" : ""}${unparse(e.b, 7)}`, 6);
    case "index":
      if (e.e.k === "id" && e.e.name === "metaclass__of" && e.args[0]?.k === "str") return `?${e.args[0].v}`;
      return `${unparse(e.e, 11)}${e.brace ? "{" : "("}${e.args.map((a) => unparse(a)).join(",")}${e.brace ? "}" : ")"}`;
    case "field": return `${unparse(e.e, 11)}.${e.name}`;
    case "dynfield": return `${unparse(e.e, 11)}.(${unparse(e.name)})`;
    case "matrix": return `${e.cell ? "{" : "["}${e.rows.map((r) => r.map((a) => unparse(a)).join(",")).join(";")}${e.cell ? "}" : "]"}`;
    case "anon": return `@(${e.params.join(",")})${unparse(e.body)}`;
    case "handle": return e.name[0] === "?" ? e.name : `@${e.name}`;
  }
}

// ------------------------------------------------------------------ entry points

/** MATLAB source -> Python source (for lib/_matlab.py). */
/**
 * A MATLAB program as Python on lib/_matlab.py.  With `cell`, a notebook cell:
 * its variables and functions stay in the session's globals for the next
 * cells, and an error is reported (MATLAB's message on stderr) without ending
 * the session; `_matlab.cell_failed()` then says the cell failed.
 */
export function matlabToPython(src: string, filename = "<matlab>", opts: { cell?: boolean; file?: boolean; octaveUpdates?: Set<string>; privateFolder?: boolean } = {}): string {
  const tokens = lex(src, !!opts.octaveUpdates);
  // Leading underscores are legal in Octave. Use the same analysis
  // escape as Python keywords to keep them distinct from emitter locals.
  if (opts.octaveUpdates) for (const t of tokens.flatMap((x) => [x, ...(x.alt ?? [])])) {
    if (t.t === "id" && t.v.startsWith("_")) t.v = "_k_" + t.v;
  }
  const p = new Parser(tokens, opts.octaveUpdates);
  let stmts = p.program();
  // (`file`: a file run as the program, as `matlab -batch name` and `run name.m` run it.  A function file, one with
  // functions and no statement outside them, runs its first function with no arguments; without this the file only
  // defined it and the run printed nothing, with exit status 0)
  if (opts.file && !stmts.length && p.functions.length) {
    stmts = new Parser(lex(p.functions[0].name)).program();
    // (line 0: the call is no line of the file, so an error's report has no frame for it, as MATLAB's has none)
    stmts[0].line = 0;
  }
  checkTreeDepth(stmts, p.functions);
  const em = new Emitter(p.functions, filename, !!opts.cell);
  if (opts.cell) em.mfile = '""';
  // (privateFolder: the program's file has a private folder beside it, which the host checked)
  else if (opts.privateFolder) {
    em.pv = "_m._prog_pv[0]";
  }
  return checkPython(em.program(stmts, src));
}

// The generated Python's own limits, which the engine's compiler has: about 99 nested blocks (a fixed limit), and
// nested brackets as deep as its stack allows (measured: 157 with Node's default stack, 92 with 600 KB, 58 with
// 400 KB, so a browser worker's smaller stack lowers it).  A program whose Python would pass either bound is MATLAB's
// syntax error instead, at its statement, never the compiler's error or a host crash: the bracket bound holds with a
// stack of 400 KB.
const MAX_PY_BRACKETS = 50;
const MAX_PY_INDENT = 90;

/** py, after checking its bracket nesting and its indentation against the engine compiler's limits; the statement
 * where either is passed (the `_L = line` the emitter writes before each) is the error's place. */
function checkPython(py: string): string {
  let depth = 0, line = 1, quote = "", i = 0, lineStart = true;
  const n = py.length;
  while (i < n) {
    const c = py[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
      i++;
      continue;
    }
    if (lineStart) {
      // (indentation: 4 spaces a level, as the emitter writes it; and the statement's MATLAB line, when marked)
      let j = i;
      while (j < n && py[j] === " ") j++;
      if ((j - i) / 4 > MAX_PY_INDENT) throw new MatlabSyntaxError(NESTING_MESSAGE, line, 1);
      const m = /^_L = (\d+)\n/.exec(py.slice(j, j + 24));
      if (m) line = Math.max(1, +m[1]);
      lineStart = false;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[" || c === "{") {
      if (++depth > MAX_PY_BRACKETS) throw new MatlabSyntaxError(NESTING_MESSAGE, line, 1);
    } else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "\n") lineStart = true;
    i++;
  }
  return py;
}

// How deep the translator's recursive walks (Emitter.expr and the statements' emission, freeNames, unparse) may go:
// checked on the whole parse tree, with an explicit stack, before any of them runs.  The parser's own bounds keep
// ordinary code far below it; this is the bound that holds whatever the constructs' mix (signs, groups, indexes,
// powers, blocks), each level counted once as the walks recurse, a chain's left spine flat as they walk it.
export const MAX_TREE_DEPTH = 160;

/** MATLAB's syntax error at the statement where the parse tree is deeper than MAX_TREE_DEPTH, else nothing. */
export function checkTreeDepth(stmts: Stmt[], functions: FuncDef[]): void {
  type Item = { s?: Stmt; e?: Expr; d: number; line: number; col: number };
  const stack: Item[] = [];
  const pushStmts = (list: Stmt[], d: number) => { for (let i = list.length - 1; i >= 0; i--) stack.push({ s: list[i], d, line: list[i].line, col: list[i].col }); };
  const pushExpr = (e: Expr | null | undefined, d: number, line: number, col: number) => { if (e) stack.push({ e, d, line, col }); };
  pushStmts(stmts, 1);
  // (each function, and the functions nested in it)
  const fns = [...functions];
  for (let k = 0; k < fns.length; k++) {
    const f = fns[k];
    pushStmts(f.body, 1);
    for (const a of [...f.args, ...(f.outArgs ?? [])]) { for (const v of a.validators) pushExpr(v, 1, a.line, 1); pushExpr(a.dflt, 1, a.line, 1); }
    if (f.nested) fns.push(...f.nested);
  }
  while (stack.length) {
    const it = stack.pop()!;
    const { d, line, col } = it;
    if (d > MAX_TREE_DEPTH) throw new MatlabSyntaxError(NESTING_MESSAGE, line, col);
    if (it.s) {
      const s = it.s;
      switch (s.k) {
        case "expr": pushExpr(s.e, d + 1, line, col); break;
        case "assign":
          pushExpr(s.rhs, d + 1, line, col);
          for (const l of s.lhs) if (l) for (const p of l.path) pushExpr(p, d + 1, line, col);
          break;
        case "if": for (const [c, b] of s.clauses) { pushExpr(c, d + 1, line, col); pushStmts(b, d + 1); } if (s.els) pushStmts(s.els, d + 1); break;
        case "for": pushExpr(s.e, d + 1, line, col); pushStmts(s.body, d + 1); break;
        case "while": pushExpr(s.cond, d + 1, line, col); pushStmts(s.body, d + 1); break;
        case "switch": pushExpr(s.e, d + 1, line, col); for (const [c, b] of s.cases) { pushExpr(c, d + 1, line, col); pushStmts(b, d + 1); } if (s.otherwise) pushStmts(s.otherwise, d + 1); break;
        case "try": pushStmts(s.body, d + 1); pushStmts(s.handler, d + 1); break;
        case "cmd": if (s.alt) pushStmts(s.alt, d); break;
      }
      continue;
    }
    const e = it.e!;
    switch (e.k) {
      case "bin": {
        // (the walks go down a chain's left spine in a loop: its operands are each one level below the chain)
        let x: Expr = e;
        while (x.k === "bin") { pushExpr(x.r, d + 1, line, col); x = x.l; }
        pushExpr(x, d + 1, line, col);
        break;
      }
      case "un": case "post": case "field": pushExpr(e.e, d + 1, line, col); break;
      case "dynfield": pushExpr(e.e, d + 1, line, col); pushExpr(e.name, d + 1, line, col); break;
      case "range": pushExpr(e.a, d + 1, line, col); pushExpr(e.step, d + 1, line, col); pushExpr(e.b, d + 1, line, col); break;
      case "index": pushExpr(e.e, d + 1, line, col); for (const a of e.args) pushExpr(a, d + 1, line, col); break;
      case "matrix": for (const r of e.rows) for (const a of r) pushExpr(a, d + 1, line, col); break;
      case "anon": pushExpr(e.body, d + 1, line, col); break;
    }
  }
}

/** the private folder the code of the file at path sees (a Python string literal), or null for no file: the private
 * folder beside it, or its own folder for a file in a private folder (whose files call one another) */
function privateOf(path: string): string | null {
  const m = /^(.*)([\\/])[^\\/]+$/.exec(path);
  if (!m || !m[1]) return null;
  const dir = m[1];
  return JSON.stringify(/(^|[\\/])private$/.test(dir) ? dir : dir + m[2] + "private");
}

/** A function file (found on the path) as Python defining its functions. */
export function matlabFunctionFileToPython(src: string): string {
  const p = new Parser(lex(src));
  const stmts = p.program();
  if (stmts.length) throw new MatlabSyntaxError("a function file has statements outside its functions", stmts[0].line, stmts[0].col);
  checkTreeDepth([], p.functions);
  const em = new Emitter(p.functions, "");
  em.mayClear = mayClear(src);
  em.mfile = '""';
  return checkPython(em.functionFile());
}

/**
 * A file found on the search path (lib/_matlab_files.py) as Python: a function file's functions, after a first line
 * `#function`, or a script's statements, to run in the caller's workspace, after a first line `#script` and the Python
 * names of its local functions.  `name` is the script's name for its frame in an error's report.  `priv`: the file has a
 * private folder (beside it, or its own folder is one), which the host checked when it read the file.
 */
export function matlabPathFileToPython(src: string, name: string, path = "", priv = false): string {
  const p = new Parser(lex(src));
  if (p.atClassdef()) {
    // (a classdef file, after a first line #class: lib/_matlab_classdef.py defines the class from it)
    const cd = p.classFile();
    checkTreeDepth([], [...cd.locals, ...cd.methods.map((m) => m.f)]);
    const em = new Emitter(cd.locals, name);
    em.mayClear = mayClear(src);
    em.fileFns = true;
    em.path = path;
    // (mfilename('class') there: the class's name)
    em.mfile = `${JSON.stringify(path)}, ${JSON.stringify(cd.name)}`;
    if (priv) em.pv = privateOf(path);
    // (its methods' access context: the class's name as it is registered, package-qualified: +a/+b/Name.m and
    // +a/+b/@Name/Name.m are class a.b.Name, as for an @-folder's method files below)
    const pk = /((?:[\\/]\+[^\\/]+)*)(?:[\\/]@[^\\/]+)?[\\/][^\\/]+$/.exec(path);
    const pkgs = pk ? pk[1].split(/[\\/]/).filter((x) => x).map((x) => x.slice(1)) : [];
    return `#class ${cd.name}\n` + checkPython(em.classFile(cd, path, [...pkgs, cd.name].join(".")));
  }
  const stmts = p.program();
  checkTreeDepth(stmts, p.functions);
  // (path: the file's absolute path, which mfilename gives; "" when unknown)
  if (!stmts.length && p.functions.length) {
    const em = new Emitter(p.functions, "");
    em.mayClear = mayClear(src);
    em.fileFns = true;
    em.path = path;
    em.mfile = JSON.stringify(path);
    em.callers = NAMES_CALLER.test(src);
    if (priv) em.pv = privateOf(path);
    if (/[\\/]private[\\/][^\\/]+$/.test(path)) em.privFile = JSON.stringify(path);
    // (a method file of a class's @-folder: its own name is the method, which a call or a handle in it reaches by
    // dispatch, not directly: @myop there names whatever myop is for its arguments; and it is a method of the
    // class, with the class's access: +a/+b/@Name is class a.b.Name)
    const at = /((?:[\\/]\+[^\\/]+)*)[\\/]@([^\\/]+)[\\/][^\\/]+$/.exec(path);
    if (at) {
      em.fnNames.delete(p.functions[0].name);
      const pkgs = at[1].split(/[\\/]/).filter((x) => x).map((x) => x.slice(1));
      em.classCtx = [...pkgs, at[2]].join(".");
      em.ownIndex = true;
    }
    return "#function\n" + checkPython(em.functionFile());
  }
  const em = new Emitter(p.functions, name);
  em.mfile = JSON.stringify(path);
  em.path = path;
  if (priv) em.pv = privateOf(path);
  em.topLit = "2";
  em.fileFns = true;
  return ["#script", ...p.functions.map((f) => pyName(f.name))].join(" ") + "\n" + checkPython(em.scriptFile(stmts, src, name));
}

/**
 * The text given to eval (and evalc, evalin, input) as Python, run in the calling code's workspace as a namespace
 * (lib/_matlab_fn/language_eval.py): with nout outputs, one expression whose values are left in _ev1, _ev2, ...; with none,
 * statements.  ctx: Emitter.evalContext's words, but its last.
 */
export function matlabEvalToPython(src: string, nout: number, pre: string, ctx: string[]): string {
  const [kind, globals, persistents, fns, imports, pv, mfile, file, infn] = ctx;
  const words = (t: string) => t.split(" ").filter((w) => w);
  const refuse = (s: { line: number; col: number }, msg: string): never => { throw new MatlabSyntaxError(msg, s.line, s.col); };
  const p = new Parser(lex(src));
  let stmts = p.program();
  if (p.functions.length) refuse({ line: p.functions[0].line, col: 1 }, "a function cannot be defined in the text of eval");
  const kept = new Map<string, string>();
  for (let w = persistents.split("\0"), k = 0; k + 1 < w.length; k += 2) kept.set(w[k], JSON.stringify(w[k + 1]));
  const known = new Set([...words(globals), ...kept.keys()]);
  const check = (list: Stmt[], loop: boolean) => {
    for (const s of list) {
      if (s.k === "return" || (!loop && (s.k === "break" || s.k === "continue"))) refuse(s, `${s.k} in the text of eval, for the code outside it, is not supported in Sagebrush`);
      if ((s.k === "global" || s.k === "persistent") && !s.names.every((n) => known.has(n))) refuse(s, `declaring a ${s.k} variable in the text of eval is not supported in Sagebrush: declare it in the code itself`);
      for (const b of bodies(s)) check(b, loop || s.k === "for" || s.k === "while");
    }
  };
  check(stmts, false);
  // (declared by the code itself: nothing to do)
  const drop = (list: Stmt[]): Stmt[] => list.filter((s) => s.k !== "global" && s.k !== "persistent");
  stmts = drop(stmts);
  const inner = (list: Stmt[]): boolean => list.some((s) => s.k === "global" || s.k === "persistent" || bodies(s).some(inner));
  if (inner(stmts)) refuse(stmts[0], "global and persistent inside a block of the text of eval are not supported in Sagebrush");
  if (kind === "anon") {
    if (stmts.length && /\bclear(vars)?\b/.test(src)) refuse(stmts[0], "clear in the text of eval in an anonymous function is not supported in Sagebrush");
    const set = [...assigned(stmts)].filter((n) => n !== "ans");
    if (set.length) refuse(stmts[0], `eval in an anonymous function makes no variables: '${set[0]}' cannot be assigned there`);
  }
  if (nout > 0) {
    const s = stmts[0];
    if (stmts.length !== 1 || s.k !== "expr") refuse(s ?? { line: 1, col: 1 }, "with an output, the text must be one expression, without an assignment");
    const lhs: LValue[] = Array.from({ length: nout }, (_, k) => ({ name: `_ev${k + 1}`, path: [], line: s.line, col: s.col }));
    stmts = [{ line: s.line, col: s.col, k: "assign", lhs, rhs: (s as Extract<Stmt, { k: "expr" }>).e, print: false, multi: nout > 1 }];
  }
  checkTreeDepth(stmts, []);
  const em = new Emitter([], "eval");
  for (const n of words(fns)) em.fnNames.add(n);
  em.mayClear = true;
  em.mfile = mfile;
  em.pv = pv || null;
  em.fileFns = file === "1";
  em.pre = pre;
  em.evalInFn = infn === "1";
  em.inScriptFile = kind !== "base";
  em.ownTop = kind === "base";
  em.topLit = kind === "base" ? "True" : kind === "script" ? "2" : "False";
  em.evalCtx = `(${ctx.map((w) => JSON.stringify(w)).join(", ")}, ${pv || "None"})`;
  const imps = words(imports);
  const scope: Scope = { fn: null, vars: new Set(known), globals: new Set(words(globals)), persistents: kept, imports: imps.length ? imps : undefined };
  return checkPython(em.evalText(stmts, scope));
}

/** a JSON-like value as a Python literal */
function pyLit(v: unknown): string {
  if (v === null || v === undefined) return "None";
  if (typeof v === "boolean") return v ? "True" : "False";
  if (typeof v === "number") return String(v);
  if (typeof v === "string") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(pyLit).join(", ")}]`;
  return `{${Object.entries(v as Record<string, unknown>).map(([k, x]) => `${JSON.stringify(k)}: ${pyLit(x)}`).join(", ")}}`;
}

/** The functions a MATLAB file defines (its first is the file's own). */
export function matlabFunctions(src: string): string[] {
  const p = new Parser(lex(src));
  p.program();
  return p.functions.map((f) => f.name);
}

// (.m files are Magma's and MATLAB's: src/m-file.ts tells them apart)
export { looksLikeMagma } from "./m-file";

/**
 * Whether MATLAB text is incomplete, so that a console (Jupyter's
 * is_complete, the page's console) waits for more lines: it ends inside a
 * block (`if` without `end`), a bracket, a `...` continuation or a block
 * comment.  Text with a real syntax error is complete: running it reports
 * the error.
 */
export function matlabIsIncomplete(src: string): boolean {
  if (inBlockComment(src)) return true;
  try {
    const toks = lex(src);
    // (x = 1 ... parses, but its continuation says more follows)
    if (toks[toks.length - 1].cont) return true;
    new Parser(toks).program();
    return false;
  } catch (e) {
    return e instanceof MatlabSyntaxError && e.atEnd;
  }
}

/** A syntax error as MATLAB reports it (for stderr). */
export function matlabSyntaxMessage(e: MatlabSyntaxError, src: string, file: string): string {
  const line = src.split("\n")[e.line - 1] ?? "";
  const where = file.startsWith("<") ? `line ${e.line}` : `File: ${file} Line: ${e.line} Column: ${e.col}`;
  return `${where}\n${e.message}\n\n${line}\n${" ".repeat(Math.max(0, e.col - 1))}^\n`;
}

/**
 * The host operations: a notebook cell for the catalog's examples, and a file
 * found on the search path (lib/_matlab_files.py), MATLAB text to Python text.
 * A file's syntax error becomes Python that raises it, with its location.
 */
export function matlabHostOps(): Record<string, (...args: any[]) => any> {
  return {
    // (code run as a notebook cell is, for the catalog's examples, lib/_matlab_examples.py
    // run: a syntax error becomes Python that reports it on stderr, as a cell's is)
    matlab_cell(src: unknown, file: unknown) {
      const s = String(src), f = String(file);
      try {
        return matlabToPython(s, f, { cell: true });
      } catch (e) {
        if (!(e instanceof MatlabSyntaxError)) throw e;
        return `import sys\nsys.stderr.write(${JSON.stringify(matlabSyntaxMessage(e, s, f))})\n`;
      }
    },
    // (eval's text, lib/_matlab_fn/language_eval.py: its Python, or after a first line "#error" why there is none)
    matlab_eval(src: unknown, nout: unknown, pre: unknown, ...ctx: unknown[]) {
      try {
        return matlabEvalToPython(String(src), Number(nout), String(pre), ctx.map(String));
      } catch (e) {
        if (!(e instanceof MatlabSyntaxError)) throw e;
        return `#error\n${e.message}`;
      }
    },
    matlab_path_file(src: unknown, file: unknown, path?: unknown, priv?: unknown) {
      const s = String(src), f = String(file);
      const name = f.replace(/\\/g, "/").split("/").pop()!.replace(/\.m$/, "");
      try {
        return matlabPathFileToPython(s, name, path === undefined ? "" : String(path), priv !== undefined && String(priv) === "1");
      } catch (e) {
        if (!(e instanceof MatlabSyntaxError)) throw e;
        return `#function\nimport _matlab as _m\nraise _m.MatlabError(${JSON.stringify(matlabSyntaxMessage(e, s, f).trimEnd())}, "MATLAB:syntax")\n`;
      }
    },
    // (a character set's table for fopen's encodings, lib/_matlab_textopts.py: the character of each byte, then of each
    // pair 81-FE, 40-FE, U+FFFD where there is none; "" for a label this host's TextDecoder doesn't have)
    matlab_charset(label: unknown) {
      let d: TextDecoder;
      try { d = new TextDecoder(String(label), { ignoreBOM: true }); } catch { return ""; }
      const out: string[] = [];
      const put = (...b: number[]) => { const c = d.decode(Uint8Array.from(b)); out.push(c.length === 1 ? c : "\ufffd"); };
      for (let b = 0; b < 256; b++) put(b);
      for (let a = 0x81; a < 0xff; a++) for (let b = 0x40; b < 0xff; b++) put(a, b);
      return out.join("");
    },
  };
}
