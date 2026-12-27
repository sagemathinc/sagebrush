// Page-order scoping's renaming for MATLAB cells (design/reactive-notebook.md,
// "Page-order scoping for redefinitions"): src/rename.ts renameInCell's
// MATLAB branch.  A MATLAB notebook reuses names from cell to cell (`x =
// linspace(...)` in one example, again in the next), and fills an array an
// earlier cell made (`M(r, c) = iter`); each later definition gets its own
// name, xʹ2 (U+02B9, which the MATLAB lexer accepts only as such a suffix and
// the runtime shows as x), and a cell reads the nearest definition above it.
//
// Occurrences are found in the MATLAB lexer's tokens (src/matlab.ts lex):
// names, not field names (s.x), strings, comments or command-syntax words.  A
// function defined in the cell has its own workspace: its names are not the
// notebook's, and are kept, as are an anonymous function's parameter and its
// uses in that function's body.  Refused (null), so the notebook asks for a
// rename by hand as before: a name used as a command (`x on`) or declared global
// or persistent; a cell listing the workspace with who or whos; and a cell
// using eval, evalin, evalc, assignin, exist, clear, clearvars, save, load,
// inputname or isvarname where a string or a command's word names it (they
// reach the workspace by name, which renaming the code does not change);
// such a name the cell assigns (`exist = 7`) is its variable from there on, and
// only its uses before that count; not a string that is an argument of isfield,
// strcmp, fprintf and the like, unless the cell uses eval, evalin or evalc; and a
// name that ?name takes for a class's.
import { lex, markOctaveUpdates, matlabToPython, octaveName } from "./matlab";

type Tok = ReturnType<typeof lex>[number];

const DYNAMIC = new Set(["eval", "evalin", "evalc", "assignin", "exist", "clear", "clearvars", "save", "load", "who", "whos", "inputname", "isvarname"]);
// (functions whose result cannot carry a string argument on as a name: a logical; not fprintf or disp, which can
// write it to a file to read back, the Codex review of #7560 round 2)
const FIELD_ONLY = new Set(["isfield", "isprop", "ismethod", "strcmp", "strcmpi", "strncmp", "strncmpi"]);
// (the functions whose arguments may be patterns selecting workspace names: who x*, clear -regexp ^x)
const SELECTS = new Set(["who", "whos", "clear", "clearvars", "save", "load"]);
const OPENERS = new Set(["if", "for", "parfor", "while", "do", "switch", "try"]);

interface Occ {
  tok: number; // its index in the tokens
  store: boolean;
  // a store that reads the previous value (`M(r, c) = v`, `s.a = v`, `c{2} = v`)
  // or may not run (in an if, a loop, a try; a for loop's or a catch's variable)
  partial: boolean;
  stmt: [number, number]; // the token indexes of its statement, first and last
}

/**
 * The token ranges, [first, last], of the anonymous functions in `toks` that have a parameter matching `re`: from the
 * @ to the end of the body (a , or ; or newline outside the body's brackets, or a bracket closing one it is in). The
 * parameter's occurrences there are the function's own, not the workspace's.
 */
function anonScopes(toks: Tok[], re: RegExp): [number, number][] {
  const out: [number, number][] = [];
  const isOp = (t: Tok | undefined, v: string) => !!t && t.t === "op" && t.v === v;
  for (let k = 0; k < toks.length; k++) {
    if (!isOp(toks[k], "@") || !isOp(toks[k + 1], "(")) continue;
    let c = k + 1, d = 0;
    for (; c < toks.length; c++) {
      const t = toks[c];
      if (t.t !== "op") continue;
      if ("([{".includes(t.v)) d++;
      else if (")]}".includes(t.v) && --d === 0) break;
    }
    if (!toks.slice(k + 2, c).some((p) => p.t === "id" && re.test(p.v))) continue;
    let e = c + 1;
    d = 0;
    for (; e < toks.length; e++) {
      const t = toks[e];
      if (t.t === "eof" || (t.t === "nl" && d <= 0)) break;
      if (t.t !== "op") continue;
      if ("([{".includes(t.v)) d++;
      else if (")]}".includes(t.v)) { if (d === 0) break; d--; }
      else if (d === 0 && (t.v === "," || t.v === ";")) break;
    }
    out.push([k, e - 1]);
  }
  return out;
}

/**
 * Whether a cell reaches the workspace by names the code does not spell: who or whos listing it (B1343), or eval,
 * clear, exist, ... called with a computed argument, clear(q) with q = 'x' (B1378). A field, s.who or s.load(x), is
 * not the function (Codex round 1 on #9253).
 */
function reachesWorkspace(cell: Tok[]): boolean {
  const toks = withReadings(cell);
  const field = (k: number) => toks[k - 1]?.t === "op" && toks[k - 1].v === ".";
  // (a name the cell first assigns, `who = 5;` or `load = [10 20]; load(2)`, is its variable there, not the function,
  // unless that statement's right-hand side names it too: Codex final round on #9253)
  const vars = new Set<string>();
  const seen = new Set<string>();
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.t !== "id" || field(k) || seen.has(t.v)) continue;
    seen.add(t.v);
    const prev = toks[k - 1];
    const atStmt = !prev || prev.t === "nl" || (prev.t === "op" && (prev.v === ";" || prev.v === ","));
    if (!atStmt || !(toks[k + 1]?.t === "op" && toks[k + 1].v === "=")) continue;
    let j = k + 2, rhsNames = false;
    for (; j < toks.length; j++) {
      const u = toks[j];
      if (u.t === "nl" || u.t === "eof" || (u.t === "op" && (u.v === ";" || u.v === ","))) break;
      if (u.t === "id" && u.v === t.v) rhsNames = true;
    }
    if (!rhsNames) vars.add(t.v);
  }
  // (an anonymous function's parameter named who, load, ... is its own in its body, @(who) who+1: not the function,
  // Codex train review on #12160)
  const anon = new Map<string, [number, number][]>();
  const anonParam = (k: number) => {
    const v = toks[k].v;
    if (!anon.has(v)) anon.set(v, anonScopes(toks, new RegExp(`^${v}$`)));
    return anon.get(v)!.some(([a, b]) => k >= a && k <= b);
  };
  // (a pattern that selects workspace names, who x* or clear('x*') or save f -regexp ^x: it reaches names it does not
  // spell, a generated xʹ2 among them, Codex train review on #12160)
  const pattern = (a: string) => a.includes("*") || /^-regexp$/i.test(a);
  // (a call inside the cell's functions to a function the cell defines, exist(a) with a local function exist, calls
  // that function: the cell's code, which reaches no workspace (the Codex review of #10359))
  const firstFn = toks.findIndex((t) => t.t === "kw" && t.v === "function");
  const ownFns = new Set<string>();
  for (let i = 0; i < toks.length; i++) {
    if (!(toks[i].t === "kw" && toks[i].v === "function")) continue;
    let j = i + 1, name: string | undefined;
    for (; j < toks.length && toks[j].t !== "nl" && toks[j].t !== "eof"; j++) {
      if (toks[j].t === "op" && toks[j].v === "=") name = undefined;
      else if (toks[j].t === "op" && toks[j].v === "(") break;
      else if (toks[j].t === "id" && name === undefined) name = toks[j].v;
    }
    if (name !== undefined) ownFns.add(name);
  }
  return toks.some((t, k) => {
    if (field(k) || vars.has(t.v)) return false;
    if (t.t === "id" && DYNAMIC.has(t.v) && anonParam(k)) return false;
    if (t.t === "id" && firstFn >= 0 && k > firstFn && ownFns.has(t.v)) return false;
    if (t.t === "id" && (t.v === "who" || t.v === "whos")) return true;
    if (t.t === "cmd" && (t.v === "who" || t.v === "whos") && !t.args?.length) return true;
    if (t.t === "cmd" && SELECTS.has(t.v) && t.args?.some(pattern)) return true;
    if (t.t === "id" && SELECTS.has(t.v) && toks[k + 1]?.t === "op" && toks[k + 1].v === "(" && literalArgs(toks, k + 1).some(pattern)) return true;
    return t.t === "id" && DYNAMIC.has(t.v) && toks[k + 1]?.t === "op" && toks[k + 1].v === "(" && !argsLiteral(toks, k + 1);
  });
}

/**
 * Whether a MATLAB cell reaches the workspace by names its code does not spell (reachesWorkspace): a notebook renaming
 * a name refuses when any cell after its second definition does, even one that never names it (Codex round 1 on
 * #9253). A cell that does not lex is not this function's to refuse.
 */
export function matlabNamesInWorkspace(source: string, name: string, rebound = false, octave = false): boolean {
  // (a cell that names the variable to save, load, clear, exist, ... in a string or a command's word reaches it by
  // that spelling, which a rename does not change: save('out.mat','x') after x's second definition would write the
  // first one. The notebook's analysis finds no read of x there, so this is checked for every cell after the second
  // definition, Codex train review on #12855)
  try {
    const toks = lex(source, octave);
    const named = word(name);
    if (toks.some((t) => t.t === "cmd" && (t.v === name || readsAsExpression(t, name) || (DYNAMIC.has(t.v) && t.args?.some((a) => named.test(a)))))) return true;
    if (namesClass(toks, name)) return true;
    // (a variable the cell assigns, exist = 7, is no lookup: callsLookup, the Codex review of #10359)
    // (a string spelling it only as a field name, an argument of isfield, strcmp and the like, doesn't: namedByString,
    // as renameMatlabCell's check, #7560)
    return callsLookup(toks) && namedByString(toks, named, rebound || rebindsFieldOnly(toks));
  } catch {
    return false;
  }
}

export function matlabReachesWorkspace(source: string, octave = false): boolean {
  try {
    return reachesWorkspace(lex(source, octave));
  } catch {
    return false;
  }
}

/** The string literal arguments' texts of the call whose ( is at `open`, to its closing ). */
function literalArgs(toks: Tok[], open: number): string[] {
  const out: string[] = [];
  let d = 0;
  for (let j = open; j < toks.length; j++) {
    const t = toks[j];
    if (t.t === "op" && "([{".includes(t.v)) d++;
    else if (t.t === "op" && ")]}".includes(t.v)) { if (--d === 0) break; }
    else if (d === 1 && (t.t === "str" || t.t === "dqstr")) out.push(t.v);
  }
  return out;
}

/** Whether the call whose ( is at `open` has only string literals as arguments (or none). */
function argsLiteral(toks: Tok[], open: number): boolean {
  let d = 0;
  for (let j = open; j < toks.length; j++) {
    const t = toks[j];
    if (t.t === "op" && "([{".includes(t.v)) { d++; if (j > open) return false; continue; }
    if (t.t === "op" && ")]}".includes(t.v)) { if (--d === 0) return true; continue; }
    if ((t.t === "op" && t.v === ",") || t.t === "nl") continue;
    if (t.t !== "str" && t.t !== "dqstr") return false;
  }
  return false;
}

/** How many [ or { brackets are open at token k. */
function bracketDepth(toks: Tok[], k: number): number {
  const stack: string[] = [];
  for (let j = 0; j < k; j++) {
    const t = toks[j];
    if (t.t !== "op") continue;
    if ("([{".includes(t.v)) stack.push(t.v);
    else if (")]}".includes(t.v)) stack.pop();
  }
  return stack.filter((b) => b !== "(").length;
}

const word = (name: string) => new RegExp(`(?<![A-Za-z0-9_\u02b9])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_\u02b9])`);

const isOp = (t: Tok | undefined, v: string) => !!t && t.t === "op" && t.v === v;

/** The tokens with, after each command that is an expression where its name is a variable (dir *x), those of that
 * expression, as a statement of its own: it may look names up too, dir *numel(who('x*')). */
const withReadings = (toks: Tok[]): Tok[] => toks.some((t) => t.alt) ? toks.flatMap((t) => {
  if (!t.alt) return [t];
  const nl: Tok = { ...t, t: "nl", v: "\n", args: undefined, alt: undefined };
  return [t, nl, ...t.alt.filter((a) => a.t !== "eof"), nl];
}) : toks;

/** Whether the name is a class's in ?name: a spelling that is never the variable, and that a rename would change. */
const namesClass = (toks: Tok[], name: string) => withReadings(toks).some((t, k, all) => t.t === "id" && t.v === name && isOp(all[k - 1], "?"));

/** Whether a command's line reads the name where the command's own name is a variable, and is then an expression
 * (dir *x, which with a variable dir is dir*x): not renamed, since the same text may be the command's word. */
const readsAsExpression = (t: Tok, name: string) => !!t.alt?.some((a) => a.t === "id" && a.v === name);

/** Whether a cell calls a function that looks names up in the workspace (DYNAMIC), other than through a variable of
 * that name the cell assigns first (`exist = 7`). */
function callsLookup(cell: Tok[]): boolean {
  const toks = withReadings(cell);
  // (a statement `exist = 7` of the cell's own code, outside brackets and blocks, which always runs: `==` is its own
  // token, and `exist =` is never command syntax.  It is a variable once the statement ends: `exist = exist('x',
  // 'var')` calls exist.  Not a field, s.exist = 7, nor a store in a function, whose workspace is its own; audit B1303)
  const assigned = new Set<string>();
  let pending: string[] = [];
  let dynamic = false, inFns = false;
  for (let k = 0, d = 0, blk = 0; k < toks.length && !dynamic; k++) {
    const t = toks[k], prev = toks[k - 1];
    if (t.t === "op" && "([{".includes(t.v)) d++;
    else if (t.t === "op" && ")]}".includes(t.v)) d--;
    else if (d <= 0 && (t.t === "nl" || isOp(t, ";") || isOp(t, ","))) { for (const p of pending) assigned.add(p); pending = []; }
    else if (t.t === "kw" && t.v === "function") {
      // (then only functions, whose workspaces are their own: the script's variable exist is not theirs, so their
      // exist is the lookup; Codex round 2)
      inFns = true;
      assigned.clear();
      pending = [];
    }
    else if (t.t === "kw" && d <= 0 && OPENERS.has(t.v)) blk++;
    else if (t.t === "kw" && d <= 0 && (t.v === "end" || t.v === "until")) blk--;
    else if ((t.t === "id" || t.t === "cmd") && DYNAMIC.has(t.v) && !assigned.has(t.v)) {
      const atStmt = !prev || prev.t === "nl" || isOp(prev, ";") || isOp(prev, ",");
      if (!inFns && t.t === "id" && d <= 0 && blk <= 0 && atStmt && isOp(toks[k + 1], "=")) pending.push(t.v);
      else dynamic = true;
    }
  }
  return dynamic;
}

/**
 * Whether a string in a cell using a DYNAMIC function may name the variable: with eval, evalin or evalc in the
 * cell, any string naming it (code may be built from it); otherwise one naming it unless it is inside a
 * FIELD_ONLY call's arguments, at any depth (`isfield(s, ('x'))`, `isfield(struct('x', 3), 'x')`: nothing in them
 * reaches further than its result), and in no DYNAMIC call's.  Any other function may hand the string on to one
 * (strcat('x'), or struct('x', 3) and then fieldnames: the Codex review of #7560).
 */
function namedByString(cell: Tok[], named: RegExp, rebound: boolean): boolean {
  const toks = withReadings(cell);
  // (a call, not a field s.eval)
  const called = (k: number) => toks[k]?.t === "id" && !(toks[k - 1]?.t === "op" && toks[k - 1].v === ".");
  const evals = toks.some((t, k) => (called(k) || t.t === "cmd") && (t.v === "eval" || t.v === "evalin" || t.v === "evalc"));
  // (the open brackets around each token: the function a ( calls, if any, or null; a ( after a space is a call only
  // outside [ ] and { }, where `[p ('x')]` is two elements)
  const open: { v: string; fn: string | null }[] = [];
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.t === "op" && "([{".includes(t.v)) {
      const inRow = open.length > 0 && open[open.length - 1].v !== "(";
      open.push({ v: t.v, fn: t.v === "(" && called(k - 1) && !(inRow && t.sp) ? toks[k - 1].v : null });
    } else if (t.t === "op" && ")]}".includes(t.v)) open.pop();
    else if ((t.t === "str" || t.t === "dqstr") && named.test(t.v)) {
      if (evals || open.some((o) => o.fn !== null && DYNAMIC.has(o.fn)) || rebound || !open.some((o) => o.fn !== null && FIELD_ONLY.has(o.fn))) return true;
    }
  }
  return false;
}

/**
 * Whether a cell may make a FIELD_ONLY name its own (`strcmp = @(n) n`, `function r = strcmp(n)`, `strcmp(1) = 'x'`):
 * any spelling of one but a call, `strcmp(...)` not followed by `=`, outside a function's header.  A lexer error
 * counts as yes.
 */
function rebindsFieldOnly(toks: Tok[]): boolean {
  let depth = 0, header = false;
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.t === "nl" || t.t === "eof") header = false;
    else if (t.t === "kw" && t.v === "function") header = true;
    if (t.t !== "id" || !FIELD_ONLY.has(t.v) || (toks[k - 1]?.t === "op" && toks[k - 1].v === ".")) continue;
    if (header || toks[k + 1]?.t !== "op" || toks[k + 1].v !== "(" || toks[k + 1].sp) return true;
    depth = 0;
    let j = k + 1;
    for (; j < toks.length; j++) {
      if (toks[j].t !== "op") continue;
      if ("([{".includes(toks[j].v)) depth++;
      else if (")]}".includes(toks[j].v) && --depth === 0) break;
    }
    if (toks[j + 1]?.t === "op" && toks[j + 1].v === "=") return true;
  }
  return false;
}

/** Whether a MATLAB cell may make a FIELD_ONLY name its own (rebindsFieldOnly); renameMatlabCell's `rebound` for the others. */
export function matlabRebindsFieldOnly(source: string, octave = false): boolean {
  try {
    return rebindsFieldOnly(lex(source, octave));
  } catch {
    return true;
  }
}

/**
 * The occurrences of global `name` in a MATLAB cell's tokens, outside the
 * cell's functions; null if the cell is refused (see above).  `lookups` false
 * skips the refusals for workspace lookups by name; `localFns` collects the
 * names of the cell's local (not nested) functions; `rebound` is
 * renameMatlabCell's (namedByString).
 */
function occurrences(toks: Tok[], name: string, opts: { lookups?: boolean; localFns?: string[]; rebound?: boolean } = {}): Occ[] | null {
  const named = word(name);
  if (opts.lookups !== false && toks.some((t) => t.t === "cmd" && (t.v === name || readsAsExpression(t, name) || (DYNAMIC.has(t.v) && t.args?.some((a) => named.test(a)))))) return null;
  if (opts.lookups !== false && namesClass(toks, name)) return null;
  const dynamic = opts.lookups !== false && callsLookup(toks);
  if (opts.lookups !== false && reachesWorkspace(toks)) return null;
  const own = anonScopes(toks, new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  // (one inside [ ] or { }, where a space ends an element and so its body ({@(x) (x+1) x}): refused, as before, rather
  // than guessed (Codex round 1 on #9253))
  if (own.some(([a]) => bracketDepth(toks, a) > 0)) return null;
  const inOwn = (k: number) => own.some(([a, b]) => k >= a && k <= b);
  if (dynamic && namedByString(toks, named, !!opts.rebound || rebindsFieldOnly(toks))) return null;
  const out: Occ[] = [];
  // (a statement's end: a newline, or a ; or , outside brackets; a newline in [ ] or { } separates rows, and the
  // lexer makes ( )'s newlines and a continuation's (...) space, the REACT review of 14073a7a)
  const stmtEnd = (from: number): number => {
    let depth = 0;
    for (let k = from; k < toks.length; k++) {
      const t = toks[k];
      if (t.t === "eof" || (t.t === "nl" && depth <= 0)) return k - 1;
      if (t.t === "op") {
        if ("([{".includes(t.v)) depth++;
        else if (")]}".includes(t.v)) depth--;
        else if (depth <= 0 && (t.v === ";" || t.v === ",")) return k - 1;
      }
    }
    return toks.length - 1;
  };
  // (the matching close of the bracket at k)
  const close = (k: number): number => {
    let depth = 0;
    for (let j = k; j < toks.length; j++) {
      const t = toks[j];
      if (t.t !== "op") continue;
      if ("([{".includes(t.v)) depth++;
      else if (")]}".includes(t.v) && --depth === 0) return j;
    }
    return toks.length - 1;
  };
  // (an index's or a field's chain from k to an `=` of the statement, outside brackets: an indexed store)
  const indexedStore = (k: number, end: number): boolean => {
    let j = k;
    while (j <= end) {
      const t = toks[j];
      if (isOp(t, "(") || isOp(t, "{")) j = close(j) + 1;
      else if (isOp(t, ".") && toks[j + 1]?.t === "id") j += 2;
      else if (isOp(t, ".") && isOp(toks[j + 1], "(")) j = close(j + 1) + 1; // s.(f)
      else break;
    }
    return j > k && isOp(toks[j], "=");
  };
  const blocks: string[] = []; // the open blocks: their keywords
  let depth = 0; // brackets
  let atStmt = true;
  let fnBlock = -1; // the block index of the function being skipped, or -1
  let argsNext = false; // at a function body's start, where an arguments block may come (src/matlab.ts atArgumentsBlock)
  let lhsEnd = -1; // in `[a, b] = ...`: the index of the `]`
  let stmt: [number, number] = [0, stmtEnd(0)];
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], prev = toks[k - 1];
    const startsStmt = atStmt;
    if (startsStmt) stmt = [k, stmtEnd(k)];
    atStmt = false;
    if (t.t === "nl") { if (depth <= 0) atStmt = true; continue; }
    // (an arguments block, before a function's first statement, closes with its own end: not the function's)
    if (startsStmt && !isOp(t, ";") && !isOp(t, ",")) {
      const u = toks[k + 1];
      if (argsNext && t.t === "id" && t.v === "arguments" && (u?.t === "nl" || (isOp(u, "(") && u.line === t.line) || isOp(u, ";"))) {
        blocks.push("arguments");
        continue;
      }
      argsNext = false;
    }
    if (t.t === "op") {
      if ("([{".includes(t.v)) depth++;
      else if (")]}".includes(t.v)) depth--;
      else if (depth === 0 && (t.v === ";" || t.v === ",")) atStmt = true;
      if (fnBlock < 0 && t.v === "[" && startsStmt) {
        const c = close(k);
        if (isOp(toks[c + 1], "=")) lhsEnd = c;
      }
      if (k === lhsEnd) lhsEnd = -1;
      continue;
    }
    if (t.t === "kw") {
      if (depth > 0) continue; // (end in an index)
      if (t.v === "function") {
        if (fnBlock < 0) opts.localFns?.push(fnName(toks, k) ?? "");
        blocks.push("function");
        if (fnBlock < 0) fnBlock = blocks.length - 1;
        argsNext = true;
      } else if (OPENERS.has(t.v)) blocks.push(t.v);
      else if (t.v === "end" || t.v === "until") {
        // (another arguments block may follow one)
        argsNext = blocks.pop() === "arguments";
        if (fnBlock >= blocks.length) fnBlock = -1;
      }
      if (fnBlock < 0 && (t.v === "global" || t.v === "persistent")) {
        for (let j = k + 1; j < toks.length && toks[j].t !== "nl" && !isOp(toks[j], ";") && !isOp(toks[j], ","); j++) if (toks[j].t === "id" && toks[j].v === name) return null;
      }
      if (["else", "try", "otherwise", "end", "break", "continue", "return"].includes(t.v)) atStmt = true;
      continue;
    }
    if (t.t !== "id" || t.v !== name || fnBlock >= 0) continue;
    // (an anonymous function's parameter, and its uses in that function's body, are the function's own (audit B1343))
    if (inOwn(k)) continue;
    // (a field, s.x; a function handle, @x, names a function)
    if (isOp(prev, ".") || isOp(prev, "@")) continue;
    // (a name-value argument's name, f(x=3) or f(a, x=3): a label, not the variable (audit B1303))
    const forVar = (prev?.t === "kw" && (prev.v === "for" || prev.v === "parfor")) || (isOp(prev, "(") && toks[k - 2]?.t === "kw" && (toks[k - 2].v === "for" || toks[k - 2].v === "parfor"));
    // (but parfor (x = 1:n, m)'s loop variable is the variable)
    if (depth > 0 && !forVar && !t.update && isOp(toks[k + 1], "=") && (isOp(prev, "(") || isOp(prev, ","))) continue;
    const inBlock = blocks.length > 0;
    const catchVar = prev?.t === "kw" && prev.v === "catch";
    if (forVar || catchVar || t.update) { out.push({ tok: k, store: true, partial: true, stmt }); continue; }
    if (startsStmt && isOp(toks[k + 1], "=")) { out.push({ tok: k, store: true, partial: inBlock, stmt }); continue; }
    if (startsStmt && indexedStore(k + 1, stmt[1])) { out.push({ tok: k, store: true, partial: true, stmt }); continue; }
    // ([a, x] = ... and [a, x(2)] = ...: one of the outputs, at the bracket's own level)
    if (lhsEnd > k && depth === 1 && (isOp(prev, "[") || isOp(prev, ",") || prev?.t === "id" || isOp(prev, ")") || isOp(prev, "}") || isOp(prev, "~"))) {
      const indexed = isOp(toks[k + 1], "(") || isOp(toks[k + 1], "{") || isOp(toks[k + 1], ".");
      out.push({ tok: k, store: true, partial: indexed || inBlock, stmt });
      continue;
    }
    out.push({ tok: k, store: false, partial: false, stmt });
  }
  return out;
}

/** the name of the function whose `function` keyword is toks[k]: function name(...), function y = name(...), function [a, b] = name */
function fnName(toks: Tok[], k: number): string | undefined {
  let first: Tok | undefined, afterEq: Tok | undefined, depth = 0;
  for (let j = k + 1; j < toks.length && toks[j].t !== "nl" && toks[j].t !== "eof"; j++) {
    const t = toks[j];
    if (t.t === "op" && "([{".includes(t.v)) depth++;
    else if (t.t === "op" && ")]}".includes(t.v)) depth--;
    else if (depth <= 0 && t.t === "op" && (t.v === ";" || t.v === ",")) break;
    else if (depth <= 0 && t.t === "op" && t.v === "=") afterEq = toks[j + 1];
    else if (!first && t.t === "id") first = t;
  }
  const fn = afterEq ?? first;
  return fn?.t === "id" ? fn.v : undefined;
}

/**
 * renameInCell for MATLAB: `from` "all" renames every occurrence of `name`
 * (a cell reading the renamed definition); "definition" (a cell redefining
 * it) keeps the occurrences before the statement that first stores it, and
 * the reads in that statement (`x = x + 1` -> `xʹ2 = x + 1`), as the previous
 * name, `before` if given.  A first store that reads the previous value or
 * may not run instead starts the new name from the previous value, on the
 * cell's first line, and renames every occurrence: `if exist('M', 'var'),
 * Mʹ2 = M; end; ` (the previous name unbound leaves the new one unbound, as
 * MATLAB's M would be).
 */
export function renameMatlabCell(source: string, name: string, to: string, opts: { from?: "all" | "definition"; before?: string; rebound?: boolean; octave?: boolean } = {}): string | null {
  let toks: Tok[];
  try {
    toks = lex(source, opts.octave);
    if (opts.octave) markOctaveUpdates(toks);
  } catch {
    return null;
  }
  const occ = occurrences(toks, name, { rebound: !!opts.rebound });
  if (occ === null) return null;
  const old = opts.before ?? name;
  const target = new Map<Occ, string>();
  let prefix = "";
  if (opts.from === "definition") {
    const first = occ.find((o) => o.store);
    // (the analysis says the cell defines it: a store this cannot find is refused)
    if (!first) return null;
    // An update in the first assignment (x = 2*++x) needs a working
    // copy too. Every use in that statement sees the same variable.
    if (first.partial || occ.some(o => o.stmt === first.stmt && toks[o.tok].update)) {
      // (a block comment must start its line: nothing can go before it)
      if (/^[ \t]*[%#]\{[ \t]*\r?$/.test(source.split("\n")[0])) return null;
      if (opts.octave) {
        // A function handle bypasses workspace variables, even exist
        // and builtin. Only the generated lookup uses the runtime spelling.
        prefix = `if (@builtin)('exist', '${octaveName(old)}', 'var'), ${to} = ${old}; end; `;
      } else {
        // The initialization's exist cannot be the cell's own variable or local function.
        const localFns: string[] = [];
        const exists = occurrences(toks, "exist", { lookups: false, localFns });
        if (exists === null || exists.some((o) => o.store) || localFns.includes("exist")) return null;
        prefix = `if exist('${old}', 'var'), ${to} = ${old}; end; `;
      }
      for (const o of occ) target.set(o, to);
    } else {
      for (const o of occ) {
        const before = o.tok < first.stmt[0] || (o.tok <= first.stmt[1] && !o.store);
        target.set(o, before ? old : to);
      }
    }
  } else for (const o of occ) target.set(o, to);
  const lines = source.split("\n");
  const reps = occ.filter((o) => target.get(o) !== name).map((o) => ({ line: toks[o.tok].line, col: toks[o.tok].col - 1, len: name.length, text: target.get(o)! }));
  reps.sort((a, b) => b.line - a.line || b.col - a.col);
  for (const r of reps) {
    const l = lines[r.line - 1];
    if (l === undefined || l.slice(r.col, r.col + r.len) !== name) return null;
    lines[r.line - 1] = l.slice(0, r.col) + r.text + l.slice(r.col + r.len);
  }
  if (prefix) lines[0] = prefix + lines[0];
  const result = lines.join("\n");
  // (and still MATLAB the translator takes: a rewrite that is not is refused, never returned broken)
  try {
    matlabToPython(result, "<cell>", { cell: true, octaveUpdates: opts.octave ? new Set() : undefined });
  } catch {
    return null;
  }
  return result;
}

/**
 * How many spellings of `name` (x, xʹ2, xʹ3, ...) a MATLAB cell has as names, in its tokens: not a field (s.x), a
 * function handle (@x), a string or a comment, nor a name-value argument's label, struct(x=3) or f(a, x=3), which
 * renaming keeps (audit B1303); a parfor (x = 1:n, m) loop's variable is one. null if the cell does not lex.
 */
export function matlabSpellings(source: string, name: string): number | null {
  let toks: Tok[];
  try {
    toks = lex(source);
  } catch {
    return null;
  }
  const isOp = (t: Tok | undefined, v: string) => !!t && t.t === "op" && t.v === v;
  const re = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\u02b9\\d+)?$`);
  const seen = new Set<string>();
  const own = anonScopes(toks, re);
  let depth = 0;
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], prev = toks[k - 1];
    for (const a of t.alt ?? []) if (a.t === "id" && re.test(a.v)) seen.add(a.v);
    if (t.t === "op" && "([{".includes(t.v)) depth++;
    else if (t.t === "op" && ")]}".includes(t.v)) depth--;
    if (t.t !== "id" || !re.test(t.v)) continue;
    if (own.some(([a, b]) => k >= a && k <= b)) continue;
    if (isOp(prev, ".") || isOp(prev, "@")) continue;
    const forVar = isOp(prev, "(") && toks[k - 2]?.t === "kw" && (toks[k - 2].v === "for" || toks[k - 2].v === "parfor");
    if (depth > 0 && !forVar && isOp(toks[k + 1], "=") && (isOp(prev, "(") || isOp(prev, ","))) continue;
    seen.add(t.v);
  }
  return seen.size;
}
