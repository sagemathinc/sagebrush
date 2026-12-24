// IPython's magic syntax in notebook cells and interactive input, in two steps.
//
// 1. magicSyntax (text): at the start of a statement,
//      %name args       a line magic (indented too)
//      %%name args      a cell magic, on the cell's first line
//      !command         a shell command (Sagebrush has no shell: an error)
//      T = %name args   assigned from a line magic (and T = !command), as
//                       IPython's MagicAssign: T = __pyjs_magic__(name, args)
//    become calls of the builtins __pyjs_magic__(name, args) and
//    __pyjs_cell_magic__(name, args[, body]), as IPython turns them into
//    get_ipython().run_line_magic(...).  Such lines are never valid Python.
//    A lexer follows Python's strings (prefixes, triple quotes, backslash
//    continuations, f-strings' replacement fields with their own strings),
//    brackets and backslash continuations, so nothing inside a string or a
//    continued statement is touched; a magic's line is opaque (its argument
//    may hold an unbalanced quote).
//
// 2. expandMagics (tree): the code %time, %timeit, %%time and %%timeit run
//    becomes part of the cell's own tree, where it was written, so it is
//    compiled with the cell (Sage's syntax, the reactive notebook's renamed
//    names, a function's locals) and analyzed with it:
//      %time S          with __pyjs_magic_api__("timer")(): S
//      %time S; E       with <timer>: S; <keep>(E)  then <kept>()  (shown: E's value)
//      %timeit [opts] S def F(IT, CLOCK): T0 = CLOCK(); for I in IT: S ...; return CLOCK() - T0
//                       __pyjs_magic_api__("timeit_run")(opts, F, top)
//    so %time's code is in its own scope (walrus, locals(), a class body),
//    %timeit's assignments are its own (a function's), as in IPython, and
//    %%time's and %%timeit's bodies keep their lines.  F, IT, CLOCK, T0 and I
//    are fresh names, used nowhere in the cell.  The other magics stay calls
//    (lib/_pyjs_magic.py).
import { parse as pyparse } from "../pyparse/src/index";
import { TokState } from "../pyparse/src/lexer";
import * as TK from "../pyparse/src/tokens.gen";
import { Py_None } from "../pyparse/src/helpers";
import { preparse } from "./sagepre";

const LINE_MAGIC = /^(\s*)%([A-Za-z_][\w.]*)(.*)$/;
const CELL_MAGIC = /^%%([A-Za-z_][\w.]*)(.*)$/;
const SHELL = /^(\s*)!(.*)$/;
// `T = %name args` and `T = !command` (assignMagic): never valid Python (no expression starts with % or !)
const ASSIGN_REST = /^\s*(?:%([A-Za-z_][\w.]*)|!(?!=))(.*)$/;
// (IPython's automagic, for pip only: `pip install X` at a statement's start is %pip, never Python, where two names
// can't stand side by side)
const PIP = /^(\s*)(pip3?)\s+((?:install|uninstall)\b.*)$/;
// Sage mode's `time STATEMENT` at the start of a statement, as Sage's `%time`: only when what follows `time`
// starts a statement (a name, a number or a string), never a use of the name `time` that is valid Python
// (`time = 3`, `time(...)`, `time.x`, `time[0]`, `time - 1`, `time in s`, `time if c else d`, ...)
const SAGE_TIME = /^(\s*)time[ \t]+(?!(?:in|is|and|or|not|if|else)(?![\p{L}\p{N}_]))(?=[\p{L}\p{N}_'"])(.*)$/u;
// magics whose argument (or body) is code, expanded into the tree
const CODE_MAGICS = new Set(["time", "timeit"]);

// The session's Python around cells: %autoreload (lib/_pyjs_magic.py), before and after a Python cell, once its extension is loaded
export const MAGIC_PRE = "import sys as _s\n_a = _s.modules.get('_pyjs_magic')\nif _a is not None: _a.pre_run_cell()\n";
// (after code that imported sys as _s)
export const MAGIC_POST = "_a = _s.modules.get('_pyjs_magic')\nif _a is not None: _a.post_run_cell()\n";
// IPython's output history, for a notebook and the Jupyter kernel (never a script or the REPL, where CPython's
// builtins._ stays): _, __ and ___, the last three values shown ('' at first), and with an execution count, _N
// and Out[N] (Out, also _oh).  As IPython's displayhook: None and Out itself are not recorded, and once the user
// assigns _, __ or ___ (or a builtin _ exists, as gettext.install makes) the namespace's three are left alone.
// The displayhooks call builtins.__pyjs_record_output__(value[, count]).
// A reactive notebook's run (src/notebook-session.ts) also calls begin(above) and end(key): each cell's last shown
// value is kept by its key, and before a run _, __ and ___ are the values shown by the 1st, 2nd and 3rd nearest
// cells above it that showed one (`above`: the keys of the cells above, nearest first), whatever ran in between.
export const outputHistory = (counted: boolean) =>
  [
    "import builtins as _b, __main__ as _m",
    // (IPython's DisplayHook output cache, get_ipython().displayhook: cache_size 1000 and cull_fraction 0.2 as
    // IPython 9's; cache_size 0 turns it off; full, the oldest fifth of Out and their _N go, with IPython's warning)
    "class _sb_OutputCache:",
    "    cache_size = 1000",
    "    cull_fraction = 0.2",
    "    def __init__(self, ns, counted):",
    "        self.ns, self.counted, self.shown = ns, counted, ['', '', '']",
    "        self.by_cell, self.run_shown = {}, None",
    "        ns['_'] = ns['__'] = ns['___'] = ''",
    "        if counted:",
    "            ns['Out'] = ns['_oh'] = {}",
    "    def __call__(self, value, count=None):",
    "        ns, shown = self.ns, self.shown",
    "        if value is None or (self.counted and value is ns.get('_oh')):",
    "            return",
    "        self.run_shown = [value]",
    "        if not self.cache_size:",
    "            return",
    "        if count is not None and len(ns.get('_oh', ())) >= self.cache_size:",
    "            self.cull_cache()",
    "        mine = all(ns.get(u, s) is s for u, s in zip(('_', '__', '___'), shown))",
    "        shown[2], shown[1], shown[0] = shown[1], shown[0], value",
    "        if mine and '_' not in __import__('builtins').__dict__:",
    "            ns['_'], ns['__'], ns['___'] = shown",
    "        if count is not None:",
    "            ns['_%d' % count] = value",
    "            ns.setdefault('_oh', {})[count] = value",
    "    def begin(self, above):",
    "        self.run_shown = None",
    "        if above is None or not self.cache_size or '_' in __import__('builtins').__dict__:",
    "            return",
    "        ns, by = self.ns, self.by_cell",
    "        if not all(ns.get(u, s) is s for u, s in zip(('_', '__', '___'), self.shown)):",
    "            return",
    "        vals = [by[k] for k in above if k in by][:3]",
    "        self.shown[:] = vals + [''] * (3 - len(vals))",
    "        ns['_'], ns['__'], ns['___'] = self.shown",
    "    def end(self, key):",
    "        r, self.run_shown = self.run_shown, None",
    "        if r is None:",
    "            self.by_cell.pop(key, None)",
    "            return False",
    "        self.by_cell[key] = r[0]",
    "        return True",
    "    def cull_cache(self):",
    "        oh = self.ns.get('_oh', {})",
    "        sz = len(oh)",
    "        cull_count = max(int(sz * self.cull_fraction), 2)",
    "        __import__('warnings').warn('Output cache limit (currently {sz} entries) hit.\\nFlushing oldest {cull_count} entries.'.format(sz=sz, cull_count=cull_count))",
    "        for i, n in enumerate(sorted(oh)):",
    "            if i >= cull_count:",
    "                break",
    "            self.ns.pop('_%i' % n, None)",
    "            oh.pop(n, None)",
    `_b.__pyjs_record_output__ = _sb_OutputCache(_m.__dict__, ${counted ? "True" : "False"})`,
    "del _b, _m, _sb_OutputCache",
    "",
  ].join("\n");

export const GET_IPYTHON = "import builtins as _b\ndef get_ipython():\n    from _pyjs_magic import get_ipython as _g\n    return _g()\n_b.get_ipython = get_ipython\ndel _b, get_ipython\n";

// Python string literals as JSON gives them, which Python reads the same
// (\uXXXX escapes, no \/)
const lit = (s: string) => JSON.stringify(s);

// ------------------------------------------------------------------ the lexer

type Ctx =
  | { k: "code"; depth: number }
  | { k: "str"; q: string; raw: boolean; f: boolean }   // q: the closing quote(s)
  | { k: "fexpr"; depth: number }                        // an f-string's {...}
  | { k: "fspec" };                                      // its :format spec
const STRING_PREFIX = /^(?:[rRuUbBfFtT]|[bB][rR]|[rR][bB]|[fF][rR]|[rR][fF]|[tT][rR]|[rR][tT])$/;
const IDENT = /[\p{L}\p{N}_]/u;

class Lexer {
  stack: Ctx[] = [{ k: "code", depth: 0 }];
  continued = false;

  /** Whether the next line starts a statement. */
  atStatement(): boolean {
    const base = this.stack[0] as { depth: number };
    return this.stack.length === 1 && base.depth === 0 && !this.continued;
  }

  line(s: string) {
    this.continued = false;
    let strContinued = false;   // (a string's text continued with \ at the line's end)
    let i = 0;
    while (i < s.length) {
      const top = this.stack[this.stack.length - 1];
      const c = s[i];
      if (top.k === "str") {
        if (c === "\\") {
          // (an escaped character, or a continued line at the end; in an
          // f-string, \{ still opens a field)
          if (i === s.length - 1) strContinued = true;
          i += top.f && (s[i + 1] === "{" || s[i + 1] === "}") ? 1 : 2;
          continue;
        }
        if (top.f && c === "{") {
          if (s[i + 1] === "{") i += 2;
          else { this.stack.push({ k: "fexpr", depth: 0 }); i++; }
          continue;
        }
        if (top.f && c === "}") { i += s[i + 1] === "}" ? 2 : 1; continue; }
        if (s.startsWith(top.q, i)) { this.stack.pop(); i += top.q.length; continue; }
        i++;
        continue;
      }
      if (top.k === "fspec") {
        if (c === "{") this.stack.push({ k: "fexpr", depth: 0 });
        else if (c === "}") { this.stack.pop(); this.stack.pop(); }
        i++;
        continue;
      }
      // code, or an f-string's replacement field
      if (c === "#") break;
      if (c === "'" || c === '"') {
        let p = i;
        while (p > 0 && /[A-Za-z]/.test(s[p - 1])) p--;
        const prefix = s.slice(p, i);
        const ok = prefix === "" || (STRING_PREFIX.test(prefix) && !(p > 0 && IDENT.test(s[p - 1])));
        const pre = ok ? prefix.toLowerCase() : "";
        const triple = s.startsWith(c.repeat(3), i);
        const q = triple ? c.repeat(3) : c;
        this.stack.push({ k: "str", q, raw: pre.includes("r"), f: pre.includes("f") || pre.includes("t") });
        i += q.length;
        continue;
      }
      if (c === "(" || c === "[" || c === "{") top.depth++;
      else if (c === ")" || c === "]" || c === "}") {
        if (top.k === "fexpr" && top.depth === 0 && c === "}") { this.stack.pop(); i++; continue; }
        top.depth = Math.max(0, top.depth - 1);
      } else if (top.k === "fexpr" && top.depth === 0 && c === ":") this.stack.push({ k: "fspec" });
      else if (c === "\\" && i === s.length - 1) this.continued = true;
      i++;
    }
    // A line's end inside a one-line string's text ends it, unless the line
    // is continued with \ (an unterminated string is the compiler's error to
    // report).  An f-string's replacement field may go on to the next line
    // (Python 3.12+), and so may a triple-quoted string.
    const top = this.stack[this.stack.length - 1];
    if (top.k === "str" && top.q.length === 1 && !strContinued) this.stack.pop();
  }
}

// %timeit's options, as lib/_pyjs_magic.py reads them: [options, statement]
export function splitTimeit(args: string): [string, string] {
  const words = args.split(" ");
  let i = 0;
  const opts: string[] = [];
  while (i < words.length) {
    const w = words[i];
    if (w === "") { i++; continue; }
    if (!(w.length > 1 && w[0] === "-" && /[A-Za-z]/.test(w[1]))) break;
    opts.push(w);
    if (["-n", "-r", "-p"].includes(w) && i + 1 < words.length) opts.push(words[++i]);
    i++;
  }
  return [opts.join(" "), words.slice(i).join(" ")];
}

// A magic's arguments, as IPython reads them: str.rstrip() at the end (JS's trimEnd() also takes U+FEFF, and not
// U+001C-U+001F or U+0085); at the start every character is theirs but the blanks after the name (IPython takes one
// space there and keeps further ones)
const PY_SPACE = /[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;
const magicArgs = (s: string): string => {
  let i = 0, j = s.length;
  while (j > 0 && PY_SPACE.test(s[j - 1])) j--;
  while (i < j && "\t\v\f ".includes(s[i])) i++;
  return s.slice(i, j);
};
// (Python's own blanks around an assignment's target: any other character stays in it, for Python to refuse)
const blanksOff = (s: string): [string, string] => {
  let i = 0, j = s.length;
  while (i < j && "\t\f ".includes(s[i])) i++;
  while (j > i && "\t\f ".includes(s[j - 1])) j--;
  return [s.slice(0, i), s.slice(i, j)];
};
const bodyIsCode = (name: string, args: string) => CODE_MAGICS.has(name) && !(name === "time" && args !== "");

/** A %%time or %%timeit cell, whose body stays code on its own lines (magicSyntax): the number of the cell's lines
 *  before its body, the blank lines at the body's start included (IPython drops them); null for any other cell. */
export function cellMagicBodyStart(src: string): number | null {
  const lines = src.split("\n");
  const first = lines.findIndex((l) => l.trim() !== "");
  const m = first >= 0 ? CELL_MAGIC.exec(lines[first]) : null;
  if (!m || !bodyIsCode(m[1], magicArgs(m[2]))) return null;
  let n = first + 1;
  while (n < lines.length && lines[n].trim() === "") n++;
  return n;
}

export function magicSyntax(src: string, sage = false): string {
  return magicSyntaxMarked(src, sage);
}

/** The cell's lines (1-based) that magicSyntax turns into `T = __pyjs_magic__(...)`: only there is such an
 *  assignment a magic's (expandMagics), never a call of a __pyjs_magic__ the user defined. */
export function assignedMagicLines(src: string, sage = false): Set<number> {
  const marks = new Set<number>();
  magicSyntaxMarked(src, sage, marks);
  return marks;
}

function magicSyntaxMarked(src: string, sage: boolean, marks?: Set<number>): string {
  if (!src.includes("%") && !src.includes("!") && !(sage && src.includes("time")) &&
    !/^\s*pip3?\s+(install|uninstall)\b/m.test(src)) return src;
  const lines = src.split("\n");
  const first = lines.findIndex((l) => l.trim() !== "");
  const before = lines.slice(0, Math.max(first, 0));
  const head = (s: string) => before.concat([s]);
  if (first >= 0) {
    const m = CELL_MAGIC.exec(lines[first]);
    if (m) {
      const name = m[1], args = magicArgs(m[2]);
      // %%time takes nothing on its line (IPython refuses a statement there);
      // %%timeit's line is its options and setup.  Their bodies stay code,
      // on their own lines (expandMagics); other cell magics' bodies are text.
      if (bodyIsCode(name, args)) {
        // (its body's own line magics too, as IPython runs them)
        return head(`__pyjs_cell_magic__(${lit(name)}, ${lit(args)})`).concat(lineMagics(lines.slice(first + 1), sage, marks, first + 1)).join("\n");
      }
      return head(`__pyjs_cell_magic__(${lit(name)}, ${lit(args)}, ${lit(lines.slice(first + 1).join("\n"))})`).join("\n");
    }
  }
  return lineMagics(lines, sage, marks).join("\n");
}

/** `T = %name args` or `T = !command`: [indent, T, name, args], else null.  T is the text before the line's first =,
 *  with no quote, # or % in it (a string or a comment may hold the =), its brackets balanced, and not ending in an
 *  operator (x += %y, x != !y stay as they are).  One scan of the line. */
function assignMagic(line: string): [string, string, string, string] | null {
  const eq = line.indexOf("=");
  if (eq < 0) return null;
  const m = ASSIGN_REST.exec(line.slice(eq + 1));
  if (!m) return null;
  const lhs = line.slice(0, eq), [indent, target] = blanksOff(lhs);
  if (!target || /['"#%]/.test(lhs) || /[-+*/@&|^<>!:~.=]$/.test(target)) return null;
  let depth = 0;
  for (const c of target) {
    if (c === "(" || c === "[" || c === "{") depth++;
    else if ((c === ")" || c === "]" || c === "}") && --depth < 0) return null;
  }
  if (depth) return null;
  return [indent, target, m[1] ?? "system", m[2]];
}

/** A magic line's statement, as Python's: [the call, the cell lines it takes, whether it is an assignment], else null.
 *  A line ending with a backslash goes on on the next: IPython joins them with a space, each without its backslash. */
function magicLine(lines: string[], i: number, sage: boolean): [string, number, boolean?] | null {
  let n = 1;
  while (lines[i + n - 1].endsWith("\\") && i + n < lines.length) n++;
  const line = n === 1 ? lines[i] : lines.slice(i, i + n).map((l, k) => k < n - 1 ? l.slice(0, -1) : l).join(" ");
  let m = LINE_MAGIC.exec(line);
  if (m) return [`${m[1]}__pyjs_magic__(${lit(m[2])}, ${lit(magicArgs(m[3]))})`, n];
  m = sage ? SAGE_TIME.exec(line) : null;
  if (m) return [`${m[1]}__pyjs_magic__("time", ${lit(magicArgs(m[2]))})`, n];
  m = SHELL.exec(line);
  if (m && !m[2].startsWith("=")) return [`${m[1]}__pyjs_magic__("system", ${lit(magicArgs(m[2]))})`, n];
  m = PIP.exec(line);
  if (m) return [`${m[1]}__pyjs_magic__("pip", ${lit(magicArgs(m[3]))})`, n];
  const a = assignMagic(line);
  if (a) return [`${a[0]}${a[1]} = __pyjs_magic__(${lit(a[2])}, ${lit(magicArgs(a[3]))})`, n, true];
  return null;
}

function lineMagics(lines: string[], sage = false, marks?: Set<number>, offset = 0): string[] {
  const lex = new Lexer();
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const mg = lex.atStatement() ? magicLine(lines, i, sage) : null;
    if (mg) {
      // (the lines it took stay, blank, so that the cell's line numbers do)
      out.push(mg[0]);
      for (let k = 1; k < mg[1]; k++) out.push("");
      if (mg[2]) marks?.add(offset + i + 1);
      i += mg[1] - 1;
      continue;
    }
    lex.line(line);
    out.push(line);
  }
  return out;
}

// ------------------------------------------------------------------ the tree

type Node = { _type: string; [k: string]: any };
const STMT_LISTS = ["body", "orelse", "finalbody"];

/** The code of a cell magic's line or a line magic: statements, or null if
 *  it does not parse (the call stays, and raises the SyntaxError when run). */
type ParseCode = (code: string) => Node[] | null;
export function codeParser(sage: boolean): ParseCode {
  return (code) => {
    try {
      return pyparse(sage ? preparse(code) : code, "exec", { sage }).body;
    } catch {
      return null;
    }
  };
}

function at(line: number, col: number) {
  return { lineno: line, col_offset: col, end_lineno: line, end_col_offset: col };
}
// every node of a parsed snippet on the magic's line
function relocate(node: any, line: number, col: number) {
  if (Array.isArray(node)) { for (const n of node) relocate(n, line, col); return; }
  if (!node || typeof node !== "object") return;
  if ("lineno" in node) {
    node.lineno = line;
    node.end_lineno = line;
    node.col_offset = col + (node.col_offset ?? 0);
    node.end_col_offset = col + (node.end_col_offset ?? 0);
  }
  for (const k of Object.keys(node)) if (k !== "_type") relocate(node[k], line, col);
}

const magicCall = (st: Node, fn: string): [string, string, Node[]] | null => {
  if (st._type !== "Expr" || st.value._type !== "Call") return null;
  return magicCallOf(st.value, fn);
};
const magicCallOf = (c: Node, fn: string): [string, string, Node[]] | null => {
  if (c._type !== "Call") return null;
  if (c.func._type !== "Name" || c.func.id !== fn || c.keywords.length || c.args.length < 2) return null;
  if (!c.args.every((a: Node) => a._type === "Constant" && typeof a.value === "string")) return null;
  return [c.args[0]?.value, c.args[1]?.value, c.args.slice(2)];
};

// every identifier in a tree (names, arguments, definitions, attributes,
// keywords, imports), so that fresh names can avoid them
function identifiers(tree: any): Set<string> {
  const out = new Set<string>();
  const walk = (n: any) => {
    if (Array.isArray(n)) { for (const x of n) walk(x); return; }
    if (!n || typeof n !== "object") return;
    for (const k of ["id", "arg", "name", "attr", "asname"]) if (typeof n[k] === "string") out.add(n[k]);
    if ((n._type === "Global" || n._type === "Nonlocal") && Array.isArray(n.names)) for (const x of n.names) out.add(x);
    for (const k of Object.keys(n)) if (k !== "_type") walk(n[k]);
  };
  walk(tree);
  return out;
}
// whether code run in a block of its own would leave it: return, yield (outside a definition of its own), or break and
// continue outside a loop of its own.  Such code is not expanded: its call compiles it, and raises the SyntaxError,
// as IPython's %time return 7 does
function escapes(code: Node[]): boolean {
  let found = false;
  const walk = (n: any, loop: boolean) => {
    if (found || !n || typeof n !== "object") return;
    if (Array.isArray(n)) { for (const x of n) walk(x, loop); return; }
    if (["FunctionDef", "AsyncFunctionDef", "ClassDef", "Lambda"].includes(n._type)) return;
    if (["Return", "Yield", "YieldFrom"].includes(n._type) || (!loop && (n._type === "Break" || n._type === "Continue"))) { found = true; return; }
    if (["For", "AsyncFor", "While"].includes(n._type)) {
      walk(n.target, loop); walk(n.iter ?? n.test, loop); walk(n.body, true); walk(n.orelse, loop);
      return;
    }
    for (const k of Object.keys(n)) if (k !== "_type") walk(n[k], loop);
  };
  walk(code, false);
  return found;
}
// a name like _pyjs_timeit_3f9a0c2b1d4e, in no use in the cell
function freshNamer(taken: Set<string>) {
  return (base: string) => {
    for (;;) {
      const n = `_pyjs_${base}_${Math.floor(Math.random() * 2 ** 48).toString(16).padStart(12, "0")}`;
      if (!taken.has(n)) { taken.add(n); return n; }
    }
  };
}

function builders(line: number, col: number, fresh: (base: string) => string) {
  const F = fresh("timeit"), IT = fresh("it"), CLOCK = fresh("clock"), T0 = fresh("t0"), I = fresh("i");
  const p = at(line, col);
  const name = (id: string, store = false, del = false): Node => ({ _type: "Name", id, ctx: { _type: del ? "Del" : store ? "Store" : "Load" }, ...p });
  const str = (v: string): Node => ({ _type: "Constant", value: v, kind: null, ...p });
  const call = (func: Node, args: Node[]): Node => ({ _type: "Call", func, args, keywords: [], ...p });
  const api = (fn: string) => call(name("__pyjs_magic_api__"), [str(fn)]);
  const noArgs = (names: string[] = []) => ({
    _type: "arguments", posonlyargs: [], vararg: null, kwonlyargs: [], kw_defaults: [], kwarg: null, defaults: [],
    args: names.map((a) => ({ _type: "arg", arg: a, annotation: null, type_comment: null, ...p })),
  });
  const expr = (value: Node): Node => ({ _type: "Expr", value, ...p });
  return {
    p, name, str, call, api, expr,
    withTimer: (body: Node[]): Node => ({ _type: "With", items: [{ _type: "withitem", context_expr: call(api("timer"), []), optional_vars: null }], body, type_comment: null, ...p }),
    // def F(IT, CLOCK): setup; T0 = CLOCK(); for I in IT: body; return CLOCK() - T0
    timeitDef: (setup: Node[], body: Node[]): Node => ({
      _type: "FunctionDef", name: F, args: noArgs([IT, CLOCK]), decorator_list: [], returns: null, type_comment: null, type_params: [], ...p,
      body: [
        ...setup,
        { _type: "Assign", targets: [name(T0, true)], value: call(name(CLOCK), []), type_comment: null, ...p },
        { _type: "For", target: name(I, true), iter: name(IT), body: body.length ? body : [{ _type: "Pass", ...p }], orelse: [], type_comment: null, ...p },
        { _type: "Return", value: { _type: "BinOp", left: call(name(CLOCK), []), op: { _type: "Sub" }, right: name(T0), ...p }, ...p },
      ],
    }),
    timeitRun: (opts: string, top: boolean): Node => expr(call(api("timeit_run"), [str(opts), name(F), { _type: "Constant", value: top, kind: null, ...p }])),
  };
}

/** Whether code ends with ;, IPython's sign to show no value: its last
 *  token, past comments and blank lines, is ; (the tokenizer's view, so a ;
 *  in a string or a comment is not one). A cell's (src/compile.ts) and
 *  %time's code's. */
export function endsWithSemicolon(src: string, sage = false): boolean {
  const tok = new TokState(src.endsWith("\n") ? src : src + "\n", { sage });
  let semi = false;
  for (let n = 0; n <= src.length + 16; n++) {
    const raw: any = { type: 0, start: -1, end: -1, level: 0, lineno: 0, col_offset: -1, end_lineno: 0, end_col_offset: -1, metadata: null };
    const t = tok.get(raw);
    if (t === TK.ENDMARKER || t < 0) break;
    if (t !== TK.NEWLINE && t !== TK.NL && t !== TK.INDENT && t !== TK.DEDENT && t !== TK.COMMENT) semi = t === TK.SEMI;
  }
  return semi;
}

/** Expand %time, %timeit, %%time and %%timeit into the tree (see above). */
export function expandMagics(tree: Node, parseCode: ParseCode, sage = false, assignedLines?: Set<number>) {
  const body: Node[] = tree.body ?? [];
  // (the code of every magic in the cell, parsed, for the names it uses)
  const taken = identifiers(tree);
  const fresh = freshNamer(taken);
  const reserve = (nodes: Node[] | null) => { if (nodes) for (const n of identifiers(nodes)) taken.add(n); return nodes; };
  const walk = (stmts: Node[], top: boolean, inClass = false) => {
    for (let i = 0; i < stmts.length; i++) {
      const st = stmts[i];
      // (T = %time S, T = %timeit S: T is bound to what the magic returns)
      // (only where magicSyntax made it: assignedLines; x: T = %time S too)
      const assigned = (st._type === "Assign" || (st._type === "AnnAssign" && st.value)) && assignedLines?.has(st.lineno);
      const lm = assigned ? magicCallOf(st.value, "__pyjs_magic__") : magicCall(st, "__pyjs_magic__");
      if (lm && CODE_MAGICS.has(lm[0]) && lm[2].length === 0) {
        const [mname, args] = lm;
        const [opts, code] = mname === "timeit" ? splitTimeit(args) : ["", args];
        const parsed = code.trim() ? reserve(parseCode(code)) : null;
        if (parsed === null || parsed.length === 0 || escapes(parsed)) continue;    // (the call reports it)
        relocate(parsed, st.lineno, st.col_offset);
        const b = builders(st.lineno, st.col_offset, fresh);
        const result = (value: Node): Node => assigned ? { ...st, value } : b.expr(value);
        let repl: Node[];
        if (mname === "time") {
          // the last statement's value, when it is an expression (%time 23;
          // 24 shows 24): kept inside the timed block, then shown (no
          // function around it: its scope is the cell's, as in IPython); not
          // when the code ends with ;, as IPython's %time 7; shows none
          const last = parsed[parsed.length - 1];
          // (assigned, T is bound to that value, else None)
          repl = last._type === "Expr" && !endsWithSemicolon(code, sage)
            ? [b.withTimer([...parsed.slice(0, -1), b.expr(b.call(b.api("keep"), [last.value]))]), result(b.call(b.api("kept"), []))]
            : [b.withTimer(parsed), ...(assigned ? [result({ _type: "Constant", value: Py_None, kind: null, ...b.p })] : [])];
        } else {
          repl = [b.timeitDef([], parsed), result(b.timeitRun(opts, top).value)];
          // (in a class body, its function is no attribute of the class: try: run finally: del F)
          if (inClass) repl = [repl[0], { _type: "Try", body: [repl[1]], handlers: [], orelse: [], finalbody: [{ _type: "Delete", targets: [b.name(repl[0].name, true, true)], ...b.p }], ...b.p }];
        }
        stmts.splice(i, 1, ...repl);
        i += repl.length - 1;
        continue;
      }
      // (inside compound statements; a function's or class's body is not the top)
      const cls = st._type === "ClassDef" || (inClass && !["FunctionDef", "AsyncFunctionDef"].includes(st._type));
      for (const k of STMT_LISTS) if (Array.isArray(st[k])) walk(st[k], top && !["FunctionDef", "AsyncFunctionDef", "ClassDef"].includes(st._type), cls);
      if (Array.isArray(st.handlers)) for (const h of st.handlers) walk(h.body, top, inClass);
      if (Array.isArray(st.cases)) for (const c of st.cases) walk(c.body, top, inClass);
    }
  };
  // a cell magic: the module's first statement
  const cm = body.length ? magicCall(body[0], "__pyjs_cell_magic__") : null;
  if (cm && cm[2].length === 0 && CODE_MAGICS.has(cm[0])) {
    const [mname, args] = cm;
    const st = body[0], rest = body.slice(1);
    // (the line magics in its body first; %%timeit's body is in a function)
    walk(rest, mname === "time");
    const setupSrc = mname === "timeit" ? splitTimeit(args)[1] : "";
    const setup = setupSrc.trim() ? reserve(parseCode(setupSrc)) : [];
    const b = builders(st.lineno, st.col_offset, fresh);
    if (mname === "time") {
      // (the last expression's value is shown, as IPython does)
      const last = rest.length && rest[rest.length - 1]._type === "Expr" ? rest.pop()! : null;
      const inner = last ? [...rest, b.expr(b.call(b.api("keep"), [last.value]))] : rest;
      tree.body = [b.withTimer(inner.length ? inner : [{ _type: "Pass", ...b.p }]), ...(last ? [b.expr(b.call(b.api("kept"), []))] : [])];
    } else {
      const [opts] = splitTimeit(args);
      if (setup === null) return;    // (the call raises the SyntaxError)
      relocate(setup, st.lineno, st.col_offset);
      tree.body = [b.timeitDef(setup, rest), b.timeitRun(opts, true)];
    }
    return;
  }
  walk(body, true);
}

/** The tree transform for cells whose text went through magicSyntax. */
export function magicTransform(sage: boolean, src?: string): (tree: any) => void {
  const parseCode = codeParser(sage);
  // (the cell's source, before magicSyntax: where its assignments from %time and %timeit are)
  const marks = src === undefined ? undefined : assignedMagicLines(src, sage);
  return (tree) => expandMagics(tree, parseCode, sage, marks);
}

// ------------------------------------------------------------------ autoreload's classes

/** A module's classes at its top level (in if, try, with and loops too, not
 *  in functions or classes), by name: whether %autoreload
 *  (lib/_pyjs_magic.py) may move a new version's methods onto the old class,
 *  that is, whether the class's code never uses the __class__ cell: no bare
 *  name __class__, and no use of super other than an explicit super(Name,
 *  obj) (super(), (super)(), an alias, in f-strings and nested code too).
 *  obj.__class__ is an attribute, not the cell.  A name defined by two class
 *  statements is not safe.  null: the source does not parse (no class is
 *  then updated). */
export function classCellReport(src: string): Record<string, boolean> | null {
  let tree: any;
  try {
    tree = pyparse(src, "exec");
  } catch {
    return null;
  }
  const dotted = (n: any): boolean => n?._type === "Name" || (n?._type === "Attribute" && dotted(n.value));
  const usesCell = (code: any): boolean => {
    let found = false;
    const walk = (n: any) => {
      if (found || !n || typeof n !== "object") return;
      if (Array.isArray(n)) { for (const x of n) walk(x); return; }
      if (n._type === "Name" && (n.id === "__class__" || n.id === "super")) { found = true; return; }
      if (n._type === "Call" && n.func?._type === "Name" && n.func.id === "super" && n.args.length === 2 && !n.keywords.length && dotted(n.args[0]) && n.args[1]._type !== "Starred") {
        // super(Name, obj): the explicit form, which the kept class satisfies
        walk(n.args);
        return;
      }
      for (const k of Object.keys(n)) if (k !== "_type") walk(n[k]);
    };
    walk(code);
    return found;
  };
  const out: Record<string, boolean> = Object.create(null);
  const seen = new Set<string>();
  const visit = (stmts: any[]) => {
    for (const st of stmts ?? []) {
      if (st._type === "ClassDef") {
        out[st.name] = !seen.has(st.name) && !usesCell(st.body);
        seen.add(st.name);
        continue;
      }
      if (st._type === "FunctionDef" || st._type === "AsyncFunctionDef") continue;
      for (const k of ["body", "orelse", "finalbody"]) if (Array.isArray(st[k])) visit(st[k]);
      for (const h of st.handlers ?? []) visit(h.body);
      for (const c of st.cases ?? []) visit(c.body);
    }
  };
  visit(tree.body);
  return out;
}

// CPython's site gives every interactive session exit() and quit(): their repr says how to leave, a call raises
// SystemExit with its code.  A prompt (the page's Console, the command line's and the Terminal's) has them, as builtins,
// unless already there.
export const QUITTERS = `import builtins as _b
class Quitter:
    def __init__(self, name, eof):
        self.name = name
        self.eof = eof
    def __repr__(self):
        return 'Use %s() or %s to exit' % (self.name, self.eof)
    def __call__(self, code=None):
        raise SystemExit(code)
for _n in ('exit', 'quit'):
    if not hasattr(_b, _n):
        setattr(_b, _n, Quitter(_n, 'Ctrl-D (i.e. EOF)'))
del _n
`;

/** MATLAB's exit and quit typed at a prompt (a status and a comment may follow): the status, else null. */
export function matlabQuit(src: string): number | null {
  const q = /^\s*(?:exit|quit)\s*(?:\(\s*(\d*)\s*\))?\s*;?\s*(?:%.*)?$/.exec(src);
  return q ? Number(q[1] || 0) : null;
}
