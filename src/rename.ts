// Renaming a global name in notebook cells, for the reactive notebook's fix of
// "x is defined by several cells" (design/reactive-notebook.md, Compatibility):
// a notebook written for Jupyter's top-to-bottom order (`x = 1` ... `x = x +
// 1` ... `print(x)`) becomes one with the same meaning in which each name has
// one defining cell (`x = 1` ... `x_2 = x + 1` ... `print(x_2)`), as `marimo
// convert` does.
//
// Occurrences are found in CPython's AST (pyparse), with Python's scoping:
// a name bound in a function (and not declared global) is the function's, as
// are comprehension variables and parameters; attributes and keyword
// arguments are not names.  Sage cells are analyzed after preparsing and
// mapped back by the order of the name's occurrences on each line (refused if
// they do not correspond); MATLAB cells in the MATLAB lexer's tokens
// (src/rename-matlab.ts); Magma cells are not renamed.
import { parse } from "../pyparse/src/index";
import { preparse } from "./sagepre";
import { isTranslated, type ModeName } from "./modes";
import { octaveName } from "./matlab";
import { matlabNamesInWorkspace, matlabReachesWorkspace, renameMatlabCell, matlabRebindsFieldOnly } from "./rename-matlab";
import { leadingIndent } from "./help-syntax";

type Mode = ModeName;

interface Occurrence {
  line: number; // 1-based
  col: number; // UTF-8 byte offset (CPython's), in the analyzed source
  end: number;
  store: boolean;
  stmt: number; // the top-level statement it is in
  // its ancestors in that statement, each with the field it is under
  path: [any, string][];
  // `import x` / `from m import x` (the name is the module's or the
  // module's attribute): renamed by adding `as`; null: cannot be (`import x.y`)
  alias?: string | null;
  // `global x` in a function: the same name as that function's assignments
  global?: true;
  // in a class body, a load that may read the class's attribute or the
  // global, depending on the run: it can only keep its name
  maybe?: true;
  // the name of a def or class: the statement (what it evaluates before
  // binding the name reads the previous value)
  def?: any;
}

const BINDING_TYPES = new Set(["FunctionDef", "AsyncFunctionDef", "ClassDef"]);
// whether the name, where the walk is, is a local (true), the global (false),
// or, in a class body before the class binds it: the global for loads, an
// attribute for stores ("store"), or either for loads, depending on the run
// ("maybe")
type Shadow = boolean | "store" | "maybe";
// the scopes a class body's names are not visible in
const SCOPES = new Set(["FunctionDef", "AsyncFunctionDef", "ClassDef", "Lambda", "ListComp", "SetComp", "DictComp", "GeneratorExp"]);
// CPython's columns are UTF-8 byte offsets
const enc = new TextEncoder(), dec = new TextDecoder("utf-8", { ignoreBOM: true }); // (a slice's leading U+FEFF is text)
const bytesLen = (s: string) => enc.encode(s).length;
const byteSlice = (s: string, a: number, b?: number) => dec.decode(enc.encode(s).subarray(a, b));

// The names `:=` binds in a comprehension (in the scope around it).
function walrusTargets(n: any): string[] {
  const out: string[] = [];
  const scan = (m: any): void => {
    if (!m || typeof m !== "object") return;
    if (Array.isArray(m)) return m.forEach(scan);
    if (m._type === "NamedExpr" && m.target?._type === "Name") out.push(m.target.id);
    if (m._type === "Lambda" || m._type === "FunctionDef" || m._type === "AsyncFunctionDef" || m._type === "ClassDef") return;
    for (const k of Object.keys(m)) if (k !== "_type") scan(m[k]);
  };
  scan(n);
  return out;
}

// Whether evaluating expression (or simple statement) `n` binds `name` by
// `:=` here: "no", "yes", or "maybe" (under `and`/`or` after the first
// operand, a conditional expression's branches, a comprehension's body, a
// chained comparison's later operands, an assert's message).
function walrusBinds(n: any, name: string): "no" | "yes" | "maybe" {
  let res: "no" | "yes" | "maybe" = "no";
  const scan = (m: any, cond: boolean): void => {
    if (!m || typeof m !== "object") return;
    if (Array.isArray(m)) return m.forEach((x) => scan(x, cond));
    switch (m._type) {
      case "NamedExpr":
        if (m.target?._type === "Name" && m.target.id === name) res = cond || res === "maybe" ? "maybe" : "yes";
        scan(m.value, cond);
        return;
      case "BoolOp": m.values.forEach((v: any, i: number) => scan(v, cond || i > 0)); return;
      case "IfExp": scan(m.test, cond); scan([m.body, m.orelse], true); return;
      // (`a < b < c` evaluates c only if a < b; an assert's message only if it fails)
      case "Compare": scan([m.left, m.comparators[0]], cond); scan(m.comparators.slice(1), true); return;
      case "Assert": scan(m.test, cond); scan(m.msg, true); return;
      case "ListComp": case "SetComp": case "DictComp": case "GeneratorExp": scan(m.generators?.[0]?.iter, cond); scan([m.elt, m.key, m.value, m.generators?.map((g: any) => [g.ifs, g.iter])], true); return;
      case "FunctionDef": case "AsyncFunctionDef": scan([m.decorator_list, m.args?.defaults, m.args?.kw_defaults], cond); return;
      case "ClassDef": scan([m.decorator_list, m.bases, m.keywords], cond); return;
      case "Lambda": scan([m.args?.defaults, m.args?.kw_defaults], cond); return;
    }
    for (const k of Object.keys(m)) if (k !== "_type") scan(m[k], cond);
  };
  scan(n, false);
  return res;
}

// Builtin classes whose metaclass is `type` (its `__prepare__` gives an empty namespace).
const TYPE_BUILTINS = ["object", "int", "float", "complex", "str", "bytes", "bytearray", "list", "tuple", "dict", "set", "frozenset",
  "property", "classmethod", "staticmethod", "type", "BaseException", "BaseExceptionGroup", "Exception", "ExceptionGroup", "GeneratorExit",
  "KeyboardInterrupt", "SystemExit", "ArithmeticError", "AssertionError", "AttributeError", "BlockingIOError", "BrokenPipeError",
  "BufferError", "ChildProcessError", "ConnectionAbortedError", "ConnectionError", "ConnectionRefusedError", "ConnectionResetError",
  "EOFError", "EnvironmentError", "FileExistsError", "FileNotFoundError", "FloatingPointError", "IOError", "ImportError",
  "IndentationError", "IndexError", "InterruptedError", "IsADirectoryError", "KeyError", "LookupError", "MemoryError",
  "ModuleNotFoundError", "NameError", "NotADirectoryError", "NotImplementedError", "OSError", "OverflowError", "PermissionError",
  "ProcessLookupError", "PythonFinalizationError", "RecursionError", "ReferenceError", "RuntimeError", "StopAsyncIteration",
  "StopIteration", "SyntaxError", "SystemError", "TabError", "TimeoutError", "TypeError", "UnboundLocalError", "UnicodeDecodeError",
  "UnicodeEncodeError", "UnicodeError", "UnicodeTranslateError", "ValueError", "ZeroDivisionError", "Warning", "BytesWarning",
  "DeprecationWarning", "EncodingWarning", "FutureWarning", "ImportWarning", "PendingDeprecationWarning", "ResourceWarning",
  "RuntimeWarning", "SyntaxWarning", "UnicodeWarning", "UserWarning"];

// Whether statement `st` surely evaluates `g.__annotations__`: not in a compound statement's body (`if debug:
// print(g.__annotations__)`), nor in a part of an expression that may be skipped, or that runs later (#15416).
function surelyAsks(st: any, g: string): boolean {
  const sure = (q: any): boolean => {
    if (!q || typeof q !== "object") return false;
    if (Array.isArray(q)) return q.some(sure);
    switch (q._type) {
      case "Attribute": return (q.attr === "__annotations__" && q.value._type === "Name" && q.value.id === g) || sure(q.value);
      case "BoolOp": return sure(q.values[0]);
      case "IfExp": return sure(q.test) || (sure(q.body) && sure(q.orelse));
      case "Compare": return sure([q.left, q.comparators[0]]);
      case "Lambda": return sure([q.args.defaults, q.args.kw_defaults]);
      case "ListComp": case "SetComp": case "DictComp": case "GeneratorExp": return sure(q.generators[0].iter);
    }
    return Object.keys(q).some((k) => k !== "_type" && sure(q[k]));
  };
  // (a compound statement's head, evaluated first; an annotated assignment's own annotation isn't evaluated there)
  switch (st._type) {
    case "Expr": case "Assign": case "AugAssign": return sure(st);
    case "AnnAssign": return sure([st.value, st.target]);
    case "If": case "While": case "Assert": return sure(st.test);
    case "For": return sure(st.iter);
  }
  return false;
}

// What a scope's own code binds (not the bodies of the functions, lambdas, classes and comprehensions in it; a
// comprehension's `:=` binds here), each name to its bindings: a class statement's node, or "other" (an assignment, a
// parameter, an import, a def, ...), or "global" / "nonlocal" for a declaration.
function scopeBindings(body: any[], params: string[] = []): Map<string, any[]> {
  const out = new Map<string, any[]>();
  const add = (id: string, b: any) => out.set(id, [...(out.get(id) ?? []), b]);
  for (const p of params) add(p, "other");
  const scan = (n: any): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(scan);
    switch (n._type) {
      case "Name": if (n.ctx?._type !== "Load") add(n.id, "other"); return;
      case "alias": add((n.asname ?? n.name).split(".")[0], "other"); return;
      case "Global": case "Nonlocal": for (const g of n.names) add(g, n._type === "Global" ? "global" : "nonlocal"); return;
      case "FunctionDef": case "AsyncFunctionDef": add(n.name, "other"); scan([n.decorator_list, n.args?.defaults, n.args?.kw_defaults]); return;
      case "ClassDef": add(n.name, n); scan([n.decorator_list, n.bases, n.keywords]); return;
      case "Lambda": scan([n.args?.defaults, n.args?.kw_defaults]); return;
      case "ListComp": case "SetComp": case "DictComp": case "GeneratorExp": for (const t of walrusTargets(n)) add(t, "other"); return;
      case "ExceptHandler": case "MatchAs": case "MatchStar": if (n.name) add(n.name, "other"); break;
      case "MatchMapping": if (n.rest) add(n.rest, "other"); break;
    }
    for (const k of Object.keys(n)) if (k !== "_type") scan(n[k]);
  };
  scan(body);
  return out;
}

// Whether a class statement's bindings make a class by `type`: no decorators (which may return anything) but
// dataclasses' `dataclass` (which returns a class made by the same metaclass, `types` holding "@dataclass" or
// "@dataclasses" where the notebook binds that name only by importing it, #5497 review round 2, 4), no keywords, and
// bases that are (`plain`, a name evaluated where the class is).
const plainClasses = (defs: any[], plain: (id: string) => boolean, types: Set<string>): boolean =>
  defs.every((d: any) => typeof d === "object" && d.decorator_list.every((e: any) => dataclassDecorator(e, types)) && !d.keywords?.length && d.bases.every((b: any) => b._type === "Name" && plain(b.id)));
const dataclassDecorator = (e: any, types: Set<string>): boolean => {
  const f = e._type === "Call" && !e.args.length ? e.func : e;
  return f._type === "Name" ? f.id === "dataclass" && types.has("@dataclass")
    : f._type === "Attribute" && f.attr === "dataclass" && f.value._type === "Name" && f.value.id === "dataclasses" && types.has("@dataclasses");
};

// Whether the notebook binds `dataclass` (`dataclasses`) anywhere only by `from dataclasses import dataclass` (`import
// dataclasses`), and never assigns an attribute `dataclass`: "@dataclass", "@dataclasses" in `out`.
function dataclassNames(trees: any[], out: Set<string>): void {
  const bad = new Set<string>();
  const scan = (n: any): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(scan);
    switch (n._type) {
      case "ImportFrom": for (const a of n.names) if ((a.asname ?? a.name) === "dataclass" && !(n.module === "dataclasses" && !n.level && a.name === "dataclass")) bad.add("dataclass"); return;
      case "Import": for (const a of n.names) if ((a.asname ?? a.name.split(".")[0]) === "dataclasses" && a.name !== "dataclasses") bad.add("dataclasses"); return;
      case "Attribute": if (n.attr === "dataclass" && n.ctx?._type !== "Load") bad.add("dataclass").add("dataclasses"); break;
      case "Name": if (n.ctx?._type !== "Load") bad.add(n.id); break;
      case "arg": bad.add(n.arg); break;
      case "FunctionDef": case "AsyncFunctionDef": case "ClassDef": bad.add(n.name); break;
      case "ExceptHandler": case "MatchAs": case "MatchStar": if (n.name) bad.add(n.name); break;
      case "MatchMapping": if (n.rest) bad.add(n.rest); break;
    }
    for (const k of Object.keys(n)) if (k !== "_type") scan(n[k]);
  };
  scan(trees.map((t) => t.body));
  for (const id of ["dataclass", "dataclasses"]) if (!bad.has(id)) out.add("@" + id);
}

// The global names that are surely classes made by `type` in the notebook whose module trees are given (null: one could
// not be read, as a cell with a magic, which may bind anything): a builtin above that no cell binds, or a name every
// cell binds only by module-level class statements without decorators or keywords whose bases are such names (a
// function or class body declaring it `global` and binding it there binds it too; a declaration alone does not, #5497
// review round 2, 3).  A class whose bases are all these gets its namespace from
// `type.__prepare__`, which is empty; any other base may bring a metaclass, whose `__prepare__` may hold a name the
// class body reads (#5497).
function typeClasses(trees: any[] | null): Set<string> {
  const out = new Set<string>();
  if (!trees) return out;
  const binds = new Map<string, any[]>();
  const globals = (n: any): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(globals);
    if (BINDING_TYPES.has(n._type)) {
      for (const [g, b] of scopeBindings(n.body)) if (b.includes("global") && b.some((d) => d !== "global")) binds.set(g, [...(binds.get(g) ?? []), "other"]);
    }
    for (const k of Object.keys(n)) if (k !== "_type") globals(n[k]);
  };
  for (const t of trees) {
    for (const [id, b] of scopeBindings(t.body)) binds.set(id, [...(binds.get(id) ?? []), ...b]);
    globals(t.body);
  }
  for (const b of TYPE_BUILTINS) if (!binds.has(b)) out.add(b);
  dataclassNames(trees, out);
  // (to a fixed point: a cycle of classes is not one)
  for (let grew = true; grew; ) {
    grew = false;
    for (const [id, defs] of binds) {
      if (!out.has(id) && plainClasses(defs, (b) => out.has(b), out)) { out.add(id); grew = true; }
    }
  }
  return out;
}

/** The occurrences of global `name` in a module's AST; `types`: the names surely classes made by `type` (typeClasses). */
function occurrences(tree: any, name: string, lines: string[], types: Set<string> = typeClasses([tree])): Occurrence[] {
  const out: Occurrence[] = [];
  // (the defs and annotated assignments of a class body whose annotations walkClass walks after the body: walk skips them)
  const lateAnnotations = new Set<any>();
  // the names a function (or lambda, comprehension) body binds, minus its
  // `global`s (with `walrus` false: not counting `:=`; with `annotations`, a
  // function's: counting `x: int`, which makes x local there)
  const localsOf = (body: any[], params: string[], walrus = true, annotations = false): Set<string> => {
    const bound = new Set(params), glob = new Set<string>();
    const scan = (n: any): void => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(scan);
      switch (n._type) {
        case "Global": case "Nonlocal": for (const g of n.names) glob.add(g); return;
        case "Name": if (n.ctx?._type !== "Load") bound.add(n.id); return;
        // (an annotation alone binds nothing, `(x): int` nowhere: REACT-44C5-2)
        case "AnnAssign": if (!n.value && n.target?._type === "Name") { if (annotations && n.simple) bound.add(n.target.id); return; } break;
        case "NamedExpr": if (walrus) scan(n.target); scan(n.value); return;
        // (a def's decorators, defaults, a class's bases are evaluated here)
        case "FunctionDef": case "AsyncFunctionDef": bound.add(n.name); scan([n.decorator_list, n.args?.defaults, n.args?.kw_defaults]); return;
        case "ClassDef": bound.add(n.name); scan([n.decorator_list, n.bases, n.keywords]); return;
        case "Lambda": scan([n.args?.defaults, n.args?.kw_defaults]); return;
        // (a comprehension's own scope, but its `:=` binds here)
        case "ListComp": case "SetComp": case "DictComp": case "GeneratorExp": if (walrus) for (const t of walrusTargets(n)) bound.add(t); return;
        case "alias": bound.add((n.asname ?? n.name).split(".")[0]); return;
        case "ExceptHandler": if (n.name) bound.add(n.name); break;
        case "MatchAs": case "MatchStar": if (n.name) bound.add(n.name); break;
        case "MatchMapping": if (n.rest) bound.add(n.rest); break;
      }
      for (const k of Object.keys(n)) if (k !== "_type") scan(n[k]);
    };
    scan(body);
    for (const g of glob) bound.delete(g);
    return bound;
  };
  const params = (args: any): string[] => args ? [...args.posonlyargs, ...args.args, ...args.kwonlyargs, args.vararg, args.kwarg].filter(Boolean).map((a: any) => a.arg) : [];
  // Whether name `id`, read where `at` (a class statement's ancestors) is, is surely a class made by `type`: looked up
  // as CPython does, in the innermost scope's own bindings (a class body's: its namespace, which a metaclass may have
  // prepared, then the scopes around it, but no other class's), the enclosing functions', then the module's (`types`),
  // #5497 review 2, 4, 6.  (A class body binding it anywhere: that class statement, and what it reads before it, may
  // be either.)
  // (a scope's bindings, by its node; a class's typeNamespace, by its node, false while it is being found: a cycle is not
  // one; each found once, not again for each path to it, #5497 review round 2, 2)
  const bindings = new Map<any, Map<string, any[]>>(), namespaces = new Map<any, boolean>();
  const bindingsOf = (s: any): Map<string, any[]> => {
    if (!bindings.has(s)) bindings.set(s, scopeBindings(s.body, s._type === "ClassDef" ? [] : params(s.args)));
    return bindings.get(s)!;
  };
  const plainAt = (id: string, at: [any, string][], here?: any): boolean => {
    let innermost = true;
    for (let j = at.length - 1; j >= 0; j--) {
      const [s, k] = at[j];
      if (k !== "body" || !BINDING_TYPES.has(s._type)) continue;
      const scope = at.slice(0, j + 1);
      const b = bindingsOf(s).get(id);
      if (s._type === "ClassDef") {
        if (!innermost) continue;
        innermost = false;
        if (!typeNamespace(s, at.slice(0, j))) return false;
        if (b?.includes("nonlocal")) return false;
        if (b?.includes("global")) return types.has(id);
        if (!b) continue;
        if (!plainBound(b, scope)) return false;
        // (bound only by class statements of the body before the one read here: that binding; else maybe the module's,
        // never an enclosing function's (a name a class body binds is read from the module before), review round 2, 1)
        const stmt = s.body.indexOf(j + 1 < at.length ? at[j + 1][0] : here);
        if (stmt >= 0 && b.every((d) => s.body.indexOf(d) >= 0 && s.body.indexOf(d) < stmt)) return true;
        return types.has(id);
      }
      innermost = false;
      if (b?.includes("nonlocal")) return false;
      if (b?.includes("global")) return types.has(id);
      if (b) return plainBound(b, scope);
    }
    return types.has(id);
  };
  const plainBound = (defs: any[], scope: [any, string][]): boolean =>
    plainClasses(defs, () => true, types) && defs.every((d) => typeNamespace(d, scope));
  // whether class statement `c` (with its ancestors `at`) gets its namespace from `type.__prepare__`: no keywords, and
  // bases surely made by `type` (else a metaclass, its own or a base's, may prepare one holding any name, #5497)
  const typeNamespace = (c: any, at: [any, string][]): boolean => {
    const known = namespaces.get(c);
    if (known !== undefined) return known;
    namespaces.set(c, false);
    const r = !c.keywords?.length && c.bases.every((b: any) => b._type === "Name" && plainAt(b.id, at, c));
    namespaces.set(c, r);
    return r;
  };
  // the position of a def's or class's name: after "def " / "class " on its line
  const defName = (n: any): [number, number] | null => {
    const text = lines[n.lineno - 1] ?? "";
    const m = new RegExp(`(?<![\\p{L}\\p{N}_])(?:def|class)\\s+(${name})(?![\\p{L}\\p{N}\\p{Mn}\\p{Mc}_\u02b9])`, "u").exec(text);
    if (!m) return null;
    const start = bytesLen(text.slice(0, m.index + m[0].length - name.length));
    return [start, start + bytesLen(name)];
  };
  // whether a function body declares `global name` (not in the scopes inside it)
  const declaresGlobalHere = (body: any[]): boolean => {
    let found = false;
    const scan = (n: any): void => {
      if (found || !n || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(scan);
      if (n._type === "Global" && n.names.includes(name)) { found = true; return; }
      if (SCOPES.has(n._type)) return;
      for (const k of Object.keys(n)) if (k !== "_type") scan(n[k]);
    };
    scan(body);
    return found;
  };
  // whether a class body declares `global name` (for the whole body)
  const declaresGlobal = (body: any[]): boolean => {
    let found = false;
    const scan = (n: any): void => {
      if (found || !n || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(scan);
      if (n._type === "Global" && n.names.includes(name)) { found = true; return; }
      if (SCOPES.has(n._type)) return;
      for (const k of Object.keys(n)) if (k !== "_type") scan(n[k]);
    };
    scan(body);
    return found;
  };
  // A class: its decorators and bases are evaluated where it is (`here`); its
  // body in execution order: a load of the name reads the class's attribute
  // once the body has bound it, before that the scope around (`outer`, which
  // is also what the functions, lambdas, comprehensions and classes nested in
  // it see); the body's own bindings are attributes, never the global
  // ("store": loads visible, stores not).  Where it depends on the run (bound
  // in one branch of an if, or in a loop) a load may read either ("maybe").
  const walkClass = (n: any, here: Shadow, outer: boolean, stmt: number, path: [any, string][]): void => {
    const p = (key: string): [any, string][] => [...path, [n, key]];
    walk(n.decorator_list, here, stmt, p("decorator_list"), outer);
    walk(n.bases, here, stmt, p("bases"), outer);
    walk(n.keywords, here, stmt, p("keywords"), outer);
    if (n.name === name && !here) {
      const d = defName(n);
      if (d) out.push({ line: n.lineno, col: d[0], end: d[1], store: true, stmt, path, def: n });
    }
    if (declaresGlobal(n.body)) return walk(n.body, false, stmt, p("body"), outer);
    // (a name the body binds anywhere, `x: int` included, is the class's: read before it is bound, it is the module's,
    // never an enclosing function's, as CPython's class scope; only a name it does not bind is the function's, B1303-3)
    // (with keywords or bases too: its namespace may come from a metaclass, its own or a base's, which may or may not
    // hold the name, but the read is never the function's; such a read is refused below, #5580)
    const own = localsOf(n.body, [], true, true).has(name);
    // (a class with keywords, as `metaclass=M`, may get its namespace from M.__prepare__, which can hold the name: a
    // read of it evaluated in the body (its statements, the defaults, decorators and bases of what it defines) that
    // would be renamed cannot be, B1303-4; stores are the class's attributes, never renamed)
    const before = out.length;
    type State = boolean | "maybe";
    const join = (a: State, b: State): State => (a === b ? a : "maybe");
    let bound: State = false;
    // (the annotations of what the body defines are read when asked for, Python 3.14, from the class's namespace as it
    // is then, normally made: walked after the body, in its final state, #5580 review; a def's, where the body may ask
    // for them before that state (by its name, locals() or vars(), or a decorator), maybe either; unless the body
    // first reads `g.__annotations__` in a statement of its own, which evaluates and keeps them then, review 2)
    const late: [any, [any, string][], State][] = [];
    // (the states anywhere in try bodies being walked, for their handlers)
    const tries: { s: State }[] = [];
    const note = () => { for (const t of tries) t.s = join(t.s, bound); };
    // (inside a function: the class's own name, surely unbound so far, is the module's; maybe bound, it keeps its
    // name, as before)
    // (and maybe bound: the module's or the class's, depending on the run: not renamable, B1303 review 5)
    const shadowOf = (b: State): Shadow => (b === true ? true : outer ? (own && b === false ? "store" : own && b === "maybe" ? "maybe" : true) : b ? "maybe" : "store");
    const now = (): Shadow => shadowOf(bound);
    // (the state before each statement of the body, for the annotations asked for there)
    const stateAt = new Map<any, State>();
    // (an expression's loads see the state before it; with a `:=` binding the
    // name, loads on both sides of it, which may read either; after it, bound
    // if the `:=` surely ran)
    const expr = (x: any, at: [any, string][]) => {
      if (!x) return;
      const w = walrusBinds(x, name);
      if (w === "no") return walk(x, now(), stmt, at, outer);
      const before = bound;
      bound = join(bound, true);
      walk(x, now(), stmt, at, outer);
      bound = w === "yes" ? true : join(before, true);
    };
    const binds = (x: any) => localsOf([x], []).has(name);
    // whether it deletes the name: `del x`, `del (x, y)`, the end of `except E as x`
    const deletes = (x: any): boolean => {
      let found = false;
      const scan = (n: any): void => {
        if (found || !n || typeof n !== "object") return;
        if (Array.isArray(n)) return n.forEach(scan);
        if ((n._type === "Name" && n.id === name && n.ctx?._type === "Del") || (n._type === "ExceptHandler" && n.name === name)) { found = true; return; }
        if (SCOPES.has(n._type)) return;
        for (const k of Object.keys(n)) if (k !== "_type") scan(n[k]);
      };
      scan(x);
      return found;
    };
    const block = (list: any[], at: [any, string][]) => { for (const st of list) one(st, at); };
    // In a block, statement after statement; where blocks meet (after an if,
    // a try, a with, a loop) the states that may arrive are joined.  An
    // exception may leave a try or a with body (one that suppresses it)
    // anywhere: all the states in it arrive.  Loops (break, continue, else)
    // are not followed: one that binds or deletes the name leaves it "maybe"
    // (unless bound before and never deleted).
    const one = (st: any, at: [any, string][]): void => {
      note();
      stateAt.set(st, bound);
      const u = (key: string, ...more: [any, string][]): [any, string][] => [...at, [st, key], ...more];
      if (st._type === "FunctionDef" || st._type === "AsyncFunctionDef" || st._type === "AnnAssign") { lateAnnotations.add(st); late.push([st, at, bound]); }
      switch (st._type) {
        case "If": {
          expr(st.test, u("test"));
          const b0 = bound;
          block(st.body, u("body"));
          const b1 = bound;
          bound = b0;
          block(st.orelse, u("orelse"));
          // (`if True:` takes its branch)
          const k = st.test._type === "Constant" && typeof st.test.value === "boolean" ? st.test.value : null;
          bound = k === null ? join(b1, bound) : k ? b1 : bound;
          break;
        }
        case "For": case "AsyncFor": case "While": {
          if (st._type !== "While") expr(st.iter, u("iter"));
          const touched = binds(st) || deletes(st);
          bound = !touched || (bound === true && !deletes(st)) ? bound : "maybe";
          const head = bound;
          if (st._type === "While") expr(st.test, u("test"));
          else {
            expr(st.target, u("target"));
            if (binds(st.target)) bound = true;
          }
          block(st.body, u("body"));
          bound = head;
          block(st.orelse, u("orelse"));
          bound = head;
          break;
        }
        case "With": case "AsyncWith": {
          const t = { s: bound };
          tries.push(t);
          for (const it of st.items) {
            expr(it.context_expr, u("items", [it, "context_expr"]));
            if (it.optional_vars) {
              expr(it.optional_vars, u("items", [it, "optional_vars"]));
              if (binds(it.optional_vars)) bound = true;
            }
          }
          block(st.body, u("body"));
          tries.pop();
          bound = join(t.s, bound);
          break;
        }
        case "Try": case "TryStar": {
          const t = { s: bound };
          tries.push(t);
          block(st.body, u("body"));
          tries.pop();
          note();
          block(st.orelse, u("orelse"));
          let end = bound;
          for (const h of st.handlers) {
            bound = t.s;
            expr(h.type, u("handlers", [h, "type"]));
            if (h.name === name) bound = true;
            block(h.body, u("handlers", [h, "body"]));
            // (`except E as x` deletes x at its end)
            if (h.name === name) bound = false;
            end = join(end, bound);
          }
          if (st.finalbody.length) {
            // (also run while an exception propagates)
            bound = join(end, t.s);
            block(st.finalbody, u("finalbody"));
          } else bound = end;
          break;
        }
        case "Match": {
          expr(st.subject, u("subject"));
          const b0 = bound;
          let end = b0; // (no case matched)
          for (const c of st.cases) {
            bound = b0;
            expr(c.pattern, u("cases", [c, "pattern"]));
            if (binds(c.pattern)) bound = "maybe"; // (a pattern may bind some of its names and fail)
            expr(c.guard, u("cases", [c, "guard"]));
            block(c.body, u("cases", [c, "body"]));
            end = join(end, bound);
          }
          bound = end;
          break;
        }
        case "Delete":
          walk(st, now(), stmt, at, outer);
          if (deletes(st)) bound = false;
          break;
        case "AnnAssign":
          // (`x: int` alone binds nothing)
          if (!st.value) { walk(st, now(), stmt, at, outer); break; }
          expr(st, at);
          if (binds(st.target)) bound = true;
          break;
        default:
          expr(st, at);
          // (`:=` done by expr)
          if (localsOf([st], [], false).has(name)) bound = true;
      }
      note();
    };
    block(n.body, p("body"));
    for (const [st, at, then] of late) {
      const a = st.args;
      if (st._type === "AnnAssign") { if (st.simple && st.target?._type === "Name") walk(st.annotation, now(), stmt, [...at, [st, "annotation"]], outer); continue; }
      const uses = n.body.filter((b: any) => b !== st && mentions(b, [st.name, "locals", "vars"]));
      // (`g.__annotations__` read, and g not otherwise mentioned)
      const asks = (b: any): boolean => {
        let ok = true;
        const scan = (q: any): void => {
          if (!ok || !q || typeof q !== "object") return;
          if (Array.isArray(q)) return q.forEach(scan);
          if (q._type === "Attribute" && q.attr === "__annotations__" && q.ctx?._type === "Load" && q.value?._type === "Name" && q.value.id === st.name) return;
          if ((q._type === "Name" && [st.name, "locals", "vars"].includes(q.id)) || (q._type === "Attribute" && q.attr === st.name)) { ok = false; return; }
          for (const k of Object.keys(q)) if (k !== "_type") scan(q[k]);
        };
        scan(b);
        // (nor where the same statement binds the name by a `:=`, before it asks or after)
        return ok && walrusBinds(b, name) === "no" && surelyAsks(b, st.name);
      };
      const first = uses[0];
      // (the name bound the same at the def and at the class's end, and nothing after the def binds or deletes it: so it
      // is whenever the annotation is asked for)
      const later = n.body.slice(n.body.indexOf(st) + 1);
      const steady = then === bound && !later.some((q: any) => binds(q) || deletes(q));
      const s: Shadow = steady || (!st.decorator_list.length && !uses.length) ? now()
        : !st.decorator_list.length && first && n.body.indexOf(first) > n.body.indexOf(st) && asks(first) && stateAt.has(first) ? shadowOf(stateAt.get(first)!) : "maybe";
      walk(st.returns, s, stmt, [...at, [st, "returns"]], outer);
      walk([...a.posonlyargs, ...a.args, ...a.kwonlyargs, a.vararg, a.kwarg].filter(Boolean).map((x: any) => x.annotation), s, stmt, [...at, [st, "annotations"]], outer);
    }
    // (a class with keywords, as `metaclass=M`, may get its namespace from M.__prepare__, which can hold the name: a
    // read the class body itself evaluates (its statements, the defaults, decorators and bases of what it defines; not
    // the bodies of its functions, classes and comprehensions) that is renamed cannot be, B1303-4, Codex round 1 item 6)
    // (so may a class with a base not surely made by `type`: it inherits the base's metaclass, #5497; and in a function
    // with its own x, a class with any bases: a read of a name its body binds, before it does, the module's or the
    // prepared namespace's, is refused too, #5580; elsewhere a class with bases made by `type` is the module's, review 3)
    if (!typeNamespace(n, path) || (outer && own && n.bases?.length)) {
      for (const o of out.slice(before)) {
        if (o.store || o.global) continue;
        const inner = o.path.slice(path.length + 1).some(([q, k]) => ((q._type === "FunctionDef" || q._type === "AsyncFunctionDef" || q._type === "Lambda" || q._type === "ClassDef") && k === "body") || k === "elt" || k === "generators");
        if (!inner) o.alias = null;
      }
    }
  };
  // `shadowed`: what the name is here; `fn`: what it is in the scopes nested
  // here (functions, lambdas, comprehensions and class bodies), which do not
  // see a class's attributes
  const walk = (n: any, shadowed: Shadow, stmt: number, path: [any, string][], fn: boolean): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((x) => walk(x, shadowed, stmt, path, fn));
    if (typeof n._type !== "string") return;
    const under = (key: string): [any, string][] => [...path, [n, key]];
    switch (n._type) {
      case "Name": {
        if (n.id !== name) return;
        // (`del x` acts on the binding there: a use, not a definition)
        // (the target of an annotation alone is no binding: REACT-44C5-1)
        const bareTarget = path.at(-1)?.[0]._type === "AnnAssign" && path.at(-1)?.[1] === "target" && path.at(-1)?.[0].value == null;
        const o: Occurrence = { line: n.lineno, col: n.col_offset, end: n.end_col_offset, store: n.ctx?._type === "Store" && !bareTarget, stmt, path };
        if (!shadowed) out.push(o);
        else if (shadowed !== true) {
          // (a class body's `x += 1` reads the global and binds the attribute:
          // not renamable)
          const aug = path.at(-1)?.[0]._type === "AugAssign" && path.at(-1)?.[1] === "target";
          // (`del x` there deletes the class's x, never the global)
          if (n.ctx?._type === "Load" || aug) out.push({ ...o, store: false, ...(shadowed === "maybe" || aug ? { maybe: true as const } : {}) });
        }
        return;
      }
      case "FunctionDef": case "AsyncFunctionDef": case "Lambda": {
        // decorators, defaults and annotations are evaluated outside
        walk(n.decorator_list, shadowed, stmt, under("decorator_list"), fn);
        walk(n.args?.defaults, shadowed, stmt, under("args"), fn);
        walk(n.args?.kw_defaults, shadowed, stmt, under("args"), fn);
        // (annotations: evaluated when asked for, Python 3.14; a class body's, by walkClass)
        if (!lateAnnotations.has(n)) walk(n.returns, shadowed, stmt, under("returns"), fn);
        const a = n.args;
        if (a && !lateAnnotations.has(n)) walk([...a.posonlyargs, ...a.args, ...a.kwonlyargs, a.vararg, a.kwarg].filter(Boolean).map((x: any) => x.annotation), shadowed, stmt, under("annotations"), fn);
        if (n._type !== "Lambda" && n.name === name && !shadowed) {
          const p = defName(n);
          if (p) out.push({ line: n.lineno, col: p[0], end: p[1], store: true, stmt, path, def: n });
        }
        const body = n._type === "Lambda" ? [n.body] : n.body;
        // (`global x` in it: the module's x there, even inside a function with its own x, B1303-2)
        const inner = n._type !== "Lambda" && declaresGlobalHere(body) ? false : fn || localsOf(body, params(n.args), true, n._type !== "Lambda").has(name);
        walk(body, inner, stmt, under("body"), inner);
        return;
      }
      case "ClassDef":
        walkClass(n, shadowed, fn, stmt, path);
        return;
      case "ListComp": case "SetComp": case "GeneratorExp": case "DictComp": {
        const gens = n.generators;
        // the first iterable is evaluated outside
        walk(gens[0]?.iter, shadowed, stmt, under("iter0"), fn);
        const targets = new Set<string>();
        for (const g of gens) localsOf([g.target], []).forEach((t) => targets.add(t));
        const inner = fn || targets.has(name);
        gens.forEach((g: any, i: number) => { walk(g.target, inner, stmt, under("generators"), inner); if (i) walk(g.iter, inner, stmt, under("generators"), inner); walk(g.ifs, inner, stmt, under("generators"), inner); });
        walk(n._type === "DictComp" ? [n.key, n.value] : [n.elt], inner, stmt, under("elt"), inner);
        return;
      }
      case "alias": {
        // `import x`, `import m as x`, `from m import x`
        const bound = (n.asname ?? n.name.split(".")[0]);
        if (bound === name && !shadowed && n.lineno !== undefined && n.asname && (n.end_lineno ?? n.lineno) !== n.lineno) {
          // (`... as \` then the name on the next line: the alias ends with it, B1303-13)
          const ln = n.end_lineno, text = lines[ln - 1] ?? "", s0 = n.end_col_offset - bytesLen(name);
          if (byteSlice(text, s0, n.end_col_offset) === name) out.push({ line: ln, col: s0, end: n.end_col_offset, store: true, stmt, path });
          else out.push({ line: n.lineno, col: 0, end: 0, store: true, stmt, path, alias: null });
        } else if (bound === name && !shadowed && n.lineno !== undefined) {
          const text = lines[n.lineno - 1] ?? "";
          const seg = byteSlice(text, n.col_offset, n.end_col_offset);
          const k = n.asname ? seg.lastIndexOf(name) : seg.indexOf(name);
          if (k >= 0) out.push({ line: n.lineno, col: n.col_offset + bytesLen(seg.slice(0, k)), end: n.col_offset + bytesLen(seg.slice(0, k + name.length)), store: true, stmt, path, ...(n.asname ? {} : { alias: n.name.includes(".") ? null : n.name }) });
        }
        return;
      }
      case "Global": {
        // (in a function: `global x` names the module's x)
        if (n.names.includes(name) && !shadowed) {
          // (names of any script; the statement may go on over `\` lines)
          // (from the statement's own column: not a `global x` in a string before it on the line, B1303-6)
          const head = lines[n.lineno - 1] ?? "", lead = byteSlice(head, 0, n.col_offset);
          const text = [head.slice(lead.length), ...lines.slice(n.lineno, n.end_lineno ?? n.lineno)].join("\n");
          const m = new RegExp(`^global(?![\\p{L}\\p{N}_])[^#]*?(?<![\\p{L}\\p{N}\\p{Mn}\\p{Mc}\\p{Pc}_\u02b9])(${name})(?![\\p{L}\\p{N}\\p{Mn}\\p{Mc}\\p{Pc}_\u02b9])`, "u").exec(text);
          if (m) {
            const at = m.index + m[0].length - name.length;
            const before = lead + text.slice(0, at), ln = n.lineno + (before.match(/\n/g)?.length ?? 0);
            const start = bytesLen(before.slice(before.lastIndexOf("\n") + 1));
            out.push({ line: ln, col: start, end: start + bytesLen(name), store: false, stmt, path, global: true });
          } else out.push({ line: n.lineno, col: 0, end: 0, store: false, stmt, path, global: true, alias: null });
        }
        return;
      }
      case "ExceptHandler":
        // `except E as x` binds x: just after E (else not renamable)
        if (n.name === name && !shadowed) {
          const ln = n.type?.end_lineno ?? n.lineno;
          const text = lines[ln - 1] ?? "";
          const from = n.type ? n.type.end_col_offset : n.col_offset;
          const after = byteSlice(text, from);
          const m = new RegExp(`^([\\s)]*as\\s+)(${name})\\s*:`).exec(after);
          if (m && n.type) {
            const start = from + bytesLen(m[1]);
            out.push({ line: ln, col: start, end: start + bytesLen(name), store: true, stmt, path });
          } else out.push({ line: n.lineno, col: 0, end: 0, store: true, stmt, path, alias: null });
        }
        break;
      case "MatchAs": case "MatchStar": case "MatchMapping": {
        // (a capture binds the name, B1303-1: `case x`, `case p as x` and `*x` end with it, a mapping's `**x` just
        // before its brace; renamed there, else not renamable)
        walk(n._type === "MatchMapping" ? [n.keys, n.patterns] : n.pattern, shadowed, stmt, under("pattern"), fn);
        const bound = n._type === "MatchMapping" ? n.rest : n.name;
        if (bound === name && !shadowed) {
          let ln = n.end_lineno ?? n.lineno, text = lines[ln - 1] ?? "";
          let e = n.end_col_offset;
          if (n._type === "MatchMapping") {
            // (`**x` follows the last value pattern (or the brace), after commas, blanks, comments and line breaks,
            // and the name may be on a later line than `**`: scanned forward from there, not back from the `}`,
            // so neither a string before it nor a comment after it is taken for it, #5496)
            const last = n.patterns.at(-1);
            ln = last ? last.end_lineno : n.lineno;
            let from = last ? last.end_col_offset : n.col_offset + 1, stars = false;
            e = -1;
            // (a lone `\r` ends a line for Python, not in `lines`: the AST's line numbers would point at other
            // lines, where a `**x` in a comment could be taken for the capture; not renamable then, as before)
            if (lines.some((l) => /\r(?!$)/.test(l))) ln = Infinity;
            for (; ln <= (n.end_lineno ?? n.lineno); ln++, from = 0) {
              text = lines[ln - 1] ?? "";
              // (before `**`: commas and the `)` closing a parenthesized value too; after it, only blanks; a
              // comment runs to the `\n`, over a `\r` (CRLF) or U+2028/9 in it, and a `\` may end a CRLF line)
              const m = new RegExp(`^(${stars ? "\\s*()" : "[\\s,)]*(\\*\\*\\s*)?"})(?:(${name})(?![\\p{L}\\p{N}\\p{Mn}\\p{Mc}\\p{Pc}_\u02b9])|(?:#[^\\n]*|\\\\\\r?)?$)`, "u").exec(byteSlice(text, from));
              if (!m) break;
              if (m[3] !== undefined) {
                if (stars || m[2] !== undefined) e = from + bytesLen(m[1]) + bytesLen(name);
                break;
              }
              stars ||= m[2] !== undefined;
            }
          }
          const s0 = e - bytesLen(name);
          if (e >= 0 && byteSlice(text, s0, e) === name) out.push({ line: ln, col: s0, end: e, store: true, stmt, path });
          else out.push({ line: n.lineno, col: 0, end: 0, store: true, stmt, path, alias: null });
        }
        return;
      }
      case "Attribute": walk(n.value, shadowed, stmt, under("value"), fn); return; // (not the attribute's name)
      case "keyword": walk(n.value, shadowed, stmt, under("value"), fn); return; // (not the argument's name)
      case "AnnAssign": {
        // (an annotation Python never evaluates, in a function or of a target
        // that is not a simple name, reads nothing: left as written, REACT-2894-1;
        // in a function's body, not a class's inside it, REACT-FACA-1)
        const scope = path.findLast(([p, k]) => k === "body" && (p._type === "FunctionDef" || p._type === "AsyncFunctionDef" || p._type === "ClassDef"));
        const inFunction = !!scope && scope[0]._type !== "ClassDef";
        walk(n.target, shadowed, stmt, under("target"), fn);
        walk(n.value, shadowed, stmt, under("value"), fn);
        if (n.simple && n.target?._type === "Name" && !inFunction && !lateAnnotations.has(n)) walk(n.annotation, shadowed, stmt, under("annotation"), fn);
        return;
      }
    }
    for (const k of Object.keys(n)) if (k !== "_type") walk(n[k], shadowed, stmt, under(k), fn);
  };
  tree.body.forEach((st: any, i: number) => walk(st, false, i, [], false));
  return out;
}

// Which occurrences read the name's previous value (before the cell's first
// definition, `first`, takes effect) and which its new one, in execution
// order: by position, except what is evaluated before the binding (an
// assignment's value, a for loop's iterable, a with item's expression, :='s
// value), which reads the old one.  Null when no one name fits: a use inside
// a loop that also contains the definition, before it (the first pass reads
// the old value, later ones the new).
// When an occurrence inside a class (or a def's header) defining the name
// runs: "now", while the class is made (the previous value); "later" (the
// new one); or "maybe", when that cannot be told from the code.  The bodies
// of functions, lambdas and generator expressions run when called or
// consumed: a lambda called where it is written, or a generator passed to a
// call (`sum(x for ...)`), now; a function or lambda or generator stored in
// the class (a method, `f = lambda: ...`) and not used in its body again,
// or a def's default, later; anything else maybe.
function timing(o: Occurrence, defIdx: number, def: any): "now" | "later" | "maybe" {
  // (a decorator is a call: whatever its name, it may run the function)
  const plainDecorators = (f: any) => f.decorator_list.length === 0;
  // (the body of the def defining the name: its decorators may call it
  // before the name is bound, REACT-98EB-1)
  if (def._type !== "ClassDef" && o.path[defIdx][1] === "body") return plainDecorators(def) ? "later" : "maybe";
  // whether `name` is read in the class's body outside `except`
  const usedInClass = (name: string, except: any): boolean => {
    if (def._type !== "ClassDef") return false;
    let found = false;
    const scan = (n: any): void => {
      if (found || !n || typeof n !== "object" || n === except) return;
      if (Array.isArray(n)) return n.forEach(scan);
      if (n._type === "Name" && n.id === name && n.ctx?._type === "Load") { found = true; return; }
      for (const k of Object.keys(n)) if (k !== "_type") scan(n[k]);
    };
    scan(def.body);
    return found;
  };
  // (in a class nested in the one defining the name, a method or an
  // annotation can be reached through that class, `D.m()` or `read(D)`,
  // while the outer body still runs: so a use of the nested class there,
  // or its decorators or metaclass, may run it before the name is bound,
  // REACT-75A8-1)
  const viaNested = (upTo: number) => def._type === "ClassDef" && o.path.slice(defIdx + 1, upTo).some(([n]) => n._type === "ClassDef" && (n.decorator_list.length || n.keywords?.length || usedInClass(n.name, n)));
  // (annotations: evaluated when asked for, Python 3.14)
  const lazy = ([n, key]: [any, string]) => ((n._type === "FunctionDef" || n._type === "AsyncFunctionDef") && (key === "annotations" || key === "returns")) || (n._type === "AnnAssign" && key === "annotation");
  // (asked for later, except: future annotations (source text); a
  // decorator, a metaclass, a method's decorator or the class body itself
  // may ask for them before the name is bound)
  if (o.path.slice(defIdx).some(lazy)) {
    if (FUTURE || def.decorator_list?.length || def.keywords?.length || viaNested(o.path.length)) return "maybe";
    if (o.path.slice(defIdx + 1).some(([n]) => (n._type === "FunctionDef" || n._type === "AsyncFunctionDef") && !plainDecorators(n))) return "maybe";
    if (def._type === "ClassDef" && mentions(def.body, ["__annotations__", "__annotate__", "annotationlib", "get_annotations", "get_type_hints", "locals", "vars"])) return "maybe";
    // (or a class body using one of its functions at all: given to a call,
    // in a container, through an alias, any of which may ask, REACT-98EB-3)
    if (def._type === "ClassDef") {
      // (its functions: also those under if, for, while, try, with and match, REACT-6748-3)
      const fns: string[] = [];
      const collect = (sts: any[]): void => {
        for (const b of sts ?? []) {
          if (b._type === "FunctionDef" || b._type === "AsyncFunctionDef") fns.push(b.name);
          else if (b._type !== "ClassDef") {
            for (const k of ["body", "orelse", "finalbody"]) if (Array.isArray(b[k])) collect(b[k]);
            for (const h of b.handlers ?? []) collect(h.body);
            for (const c of b.cases ?? []) collect(c.body);
          }
        }
      };
      collect(def.body);
      if (fns.some((f: string) => usedInClass(f, null))) return "maybe";
    }
    return "later";
  }
  for (let j = defIdx + 1; j < o.path.length; j++) {
    const [n, key] = o.path[j];
    const deferred = ((n._type === "FunctionDef" || n._type === "AsyncFunctionDef" || n._type === "Lambda") && key === "body") ||
      (n._type === "GeneratorExp" && (key === "elt" || key === "generators"));
    if (!deferred) continue;
    const [p, pkey] = o.path[j - 1] ?? [null, ""];
    if (n._type === "Lambda" && p?._type === "Call" && pkey === "func") continue;
    if ((n._type === "GeneratorExp" || n._type === "Lambda") && consumed(o.path, j)) continue;
    // a default of a function: runs when it is called, or anything given
    // the function calls it (its decorators, its class's decorators,
    // metaclass or body: REACT-98EB-1); a lambda's: not followed
    if ((p?._type === "FunctionDef" || p?._type === "AsyncFunctionDef" || p?._type === "Lambda") && pkey === "args") {
      if (p._type === "Lambda" || !plainDecorators(p)) return "maybe";
      if (def._type === "ClassDef" && (def.decorator_list.length || def.keywords?.length || usedInClass(p.name, p) || viaNested(j))) return "maybe";
      return "later";
    }
    let name: string | null = null;
    if (n._type === "FunctionDef" || n._type === "AsyncFunctionDef") {
      if (!plainDecorators(n)) return "maybe";
      name = n.name;
    } else if ((p?._type === "Assign" && p.targets.length === 1 && p.targets[0]._type === "Name") && pkey === "value") name = p.targets[0].id;
    else if (p?._type === "AnnAssign" && p.target._type === "Name" && pkey === "value") name = p.target.id;
    if (name === null) return "maybe";
    // (a class decorator, or a metaclass, may call it before the name is bound)
    if (def._type === "ClassDef" && (def.decorator_list.length || def.keywords?.length)) return "maybe";
    return usedInClass(name, n) || viaNested(j) ? "maybe" : "later";
  }
  return "now";
}

// Whether a lambda or generator (path entry j) is given to a call that runs
// it before returning: never assumed.  A name, even list or sorted, may be
// another cell's function, and builtins' arguments have roles (sum's start,
// max's several arguments) that keep what they are given; a lambda or
// generator given to any call may run later, and a read of the redefined
// name in it is refused.
const consumed = (_path: [any, string][], _j: number) => false;

// Whether a string constant's own literals (its span in the source:
// concatenated literals, the comments and line breaks between them) write a
// surrogate as an escape, \ud800 or \U0000d800: not in a raw literal, not
// after an escaped backslash (REACT-2E62-1).  True when its source cannot be
// read so (conservative).
function surrogateEscape(e: any): boolean {
  // (columns are UTF-8 byte offsets)
  const at = (line: string, bytes: number) => {
    let i = 0, b = 0;
    while (i < line.length && b < bytes) { const c = line.codePointAt(i)!; b += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; i += c > 0xffff ? 2 : 1; }
    return i;
  };
  const first = e.lineno - 1, last = (e.end_lineno ?? e.lineno) - 1;
  if (!SOURCE[first] || !SOURCE[last]) return true;
  const t = first === last ? SOURCE[first].slice(at(SOURCE[first], e.col_offset), at(SOURCE[first], e.end_col_offset)) :
    [SOURCE[first].slice(at(SOURCE[first], e.col_offset)), ...SOURCE.slice(first + 1, last), SOURCE[last].slice(0, at(SOURCE[last], e.end_col_offset))].join("\n");
  let i = 0;
  while (i < t.length) {
    const c = t[i];
    // (whitespace between tokens as the lexer skips it, form feed too: REACT-006F-1)
    if (c === " " || c === "\t" || c === "\f" || c === "\n" || c === "\r" || c === "(" || c === ")") { i++; continue; }
    if (c === "\\" && (t[i + 1] === "\n" || t[i + 1] === "\r")) { i += 2; continue; }
    if (c === "#") { while (i < t.length && t[i] !== "\n") i++; continue; }
    const pre = /^[rRbBuU]{0,2}/.exec(t.slice(i))![0];
    const raw = /[rR]/.test(pre);
    i += pre.length;
    const q = t[i];
    if (q !== "'" && q !== '"') return true;
    const close = t.startsWith(q.repeat(3), i) ? q.repeat(3) : q;
    i += close.length;
    for (;;) {
      if (i >= t.length) return true;
      if (t.startsWith(close, i)) { i += close.length; break; }
      if (t[i] === "\\") {
        if (!raw && ((t[i + 1] === "u" && /^[dD][89a-fA-F][0-9a-fA-F]{2}$/.test(t.slice(i + 2, i + 6))) || (t[i + 1] === "U" && /^0000[dD][89a-fA-F][0-9a-fA-F]{2}$/.test(t.slice(i + 2, i + 10))))) return true;
        i += 2;
        continue;
      }
      i++;
    }
  }
  return false;
}

// (whether the cell being renamed has `from __future__ import annotations`)
let FUTURE = false;
// (and its lines, as analyzed)
let SOURCE: string[] = [];

// The outermost part of an occurrence's statement that runs later than it is
// written: a function's body, a lambda's (unless called where it is
// written, or given to a call that runs it), a generator expression's body
// (unless given to a call that consumes it), an annotation; with the index
// in its path.
function deferredOf(o: Occurrence): { node: any; j: number; kind: "callable" | "annotation" } | null {
  for (let j = 0; j < o.path.length; j++) {
    const [n, key] = o.path[j];
    const [p, pkey] = o.path[j - 1] ?? [null, ""];
    if ((n._type === "FunctionDef" || n._type === "AsyncFunctionDef") && (key === "annotations" || key === "returns")) return { node: n, j, kind: "annotation" };
    if ((n._type === "AnnAssign" && key === "annotation") || (n._type === "TypeAlias" && key === "value") || (n._type === "TypeVar" && key === "bound")) return { node: n, j, kind: "annotation" };
    if ((n._type === "FunctionDef" || n._type === "AsyncFunctionDef") && key === "body") return { node: n, j, kind: "callable" };
    const passed = consumed(o.path, j);
    if (n._type === "Lambda" && key === "body" && !(p?._type === "Call" && pkey === "func") && !passed) return { node: n, j, kind: "callable" };
    if (n._type === "GeneratorExp" && (key === "elt" || key === "generators") && !passed) return { node: n, j, kind: "callable" };
  }
  return null;
}

// The name a callable written in a statement is kept under: a def's, or the
// target of `f = lambda: ...` / `g = (... for ...)`; else null.
function callableName(o: Occurrence, d: { node: any; j: number }): string | null {
  const n = d.node;
  if (n._type === "FunctionDef" || n._type === "AsyncFunctionDef") return n.name;
  const [p, pkey] = o.path[d.j - 1] ?? [null, ""];
  if (p?._type === "Assign" && pkey === "value" && p.targets.length === 1 && p.targets[0]._type === "Name") return p.targets[0].id;
  if (p?._type === "AnnAssign" && pkey === "value" && p.target._type === "Name") return p.target.id;
  return null;
}

// Where a cell's top-level statements use `fname`: each use's statement,
// position, whether it is a plain call that runs where it is written, and
// whether that runs exactly once (not under an if, a loop, `and`/`or`, a
// comprehension, an exception handler).
type Use = { stmt: number; line: number; col: number; call: boolean; once: boolean; node: any; path: [any, string][] };
function usesOf(body: any[], fname: string): Use[] {
  const out: Use[] = [];
  // (path: its ancestors in the statement, each with the field it is under, as an Occurrence's)
  const scan = (n: any, stmt: number, later: boolean, maybe: boolean, parent: any, key: string, path: [any, string][] = []): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((x, i) => scan(x, stmt,
      // (a generator's later iterables run when it is consumed)
      later || (parent?._type === "GeneratorExp" && key === "generators" && i > 0),
      // (`and`/`or` after the first; a chained comparison's later operands; a
      // comprehension's later iterables)
      maybe || (parent?._type === "BoolOp" && key === "values" && i > 0) || (parent?._type === "Compare" && key === "comparators" && i > 0) ||
        ((parent?._type === "ListComp" || parent?._type === "SetComp" || parent?._type === "DictComp") && key === "generators" && i > 0),
      parent, key, path));
    if (n._type === "Name" && n.id === fname && n.ctx?._type === "Load") {
      const call = !later && parent?._type === "Call" && key === "func";
      out.push({ stmt, line: n.lineno, col: n.col_offset, call, once: call && !maybe, node: call ? parent : null, path });
      return;
    }
    for (const k of Object.keys(n)) {
      if (k === "_type") continue;
      const deferred = ((n._type === "FunctionDef" || n._type === "AsyncFunctionDef" || n._type === "Lambda") && k === "body") || (n._type === "GeneratorExp" && k !== "generators") ||
        (n._type === "comprehension" && (k === "ifs" || k === "target") && parent?._type === "GeneratorExp") ||
        // (annotations: evaluated when asked for)
        (n._type === "arg" && k === "annotation") || ((n._type === "FunctionDef" || n._type === "AsyncFunctionDef") && k === "returns") || (n._type === "AnnAssign" && k === "annotation");
      const t = n._type;
      const cond = (t === "If" && k !== "test") || (t === "IfExp" && k !== "test") || ((t === "For" || t === "AsyncFor") && k !== "iter") || t === "While" ||
        // (a try body may stop at any statement; an assert's message runs
        // only when it fails)
        ((t === "Try" || t === "TryStar") && (k === "body" || k === "handlers" || k === "orelse")) || t === "Match" && k === "cases" || (t === "Assert" && k === "msg") ||
        // (a context manager may suppress an exception from its body)
        ((t === "With" || t === "AsyncWith") && k === "body") ||
        ((t === "ListComp" || t === "SetComp" || t === "DictComp" || t === "GeneratorExp") && k !== "generators") || t === "comprehension" && k !== "iter";
      scan(n[k], stmt, later || deferred, maybe || cond, n, k, [...path, [n, k]]);
    }
  };
  body.forEach((st, i) => scan(st, i, false, false, null, ""));
  return out;
}

// Whether code passes any of `names` to a call (as an argument).
function passesAny(n: any, names: Set<string>): boolean {
  if (!n || typeof n !== "object") return false;
  if (Array.isArray(n)) return n.some((x) => passesAny(x, names));
  if (n._type === "Call" && [...n.args, ...n.keywords.map((k: any) => k.value)].some((a: any) => a?._type === "Name" && names.has(a.id))) return true;
  return Object.keys(n).some((k) => k !== "_type" && passesAny(n[k], names));
}

// Whether code makes a call.
function hasCall(n: any): boolean {
  if (!n || typeof n !== "object") return false;
  if (Array.isArray(n)) return n.some(hasCall);
  return n._type === "Call" || Object.keys(n).some((k) => k !== "_type" && hasCall(n[k]));
}

// Whether code mentions any of `names` (as names or attributes).
function mentions(n: any, names: string[]): boolean {
  if (!n || typeof n !== "object") return false;
  if (Array.isArray(n)) return n.some((x) => mentions(x, names));
  if ((n._type === "Name" && names.includes(n.id)) || (n._type === "Attribute" && names.includes(n.attr))) return true;
  return Object.keys(n).some((k) => k !== "_type" && mentions(n[k], names));
}

// Whether a statement may return or raise (not counting nested scopes).
function exits(n: any): boolean {
  if (!n || typeof n !== "object") return false;
  if (Array.isArray(n)) return n.some(exits);
  if (n._type === "Return" || n._type === "Raise" || n._type === "Assert") return true;
  if (n._type === "FunctionDef" || n._type === "AsyncFunctionDef" || n._type === "ClassDef" || n._type === "Lambda") return false;
  return Object.keys(n).some((k) => k !== "_type" && exits(n[k]));
}

// Whether calling `fname` runs this function's body, where written: a plain
// def (not async, not a generator, not decorated), the only binding of its
// name in the cell.
function plainSetter(f: any, fname: string, body: any[]): boolean {
  if (f._type !== "FunctionDef" || f.decorator_list.length) return false;
  let ok = true, defs = 0;
  const scan = (n: any, inF: boolean): void => {
    if (!ok || !n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((x) => scan(x, inF));
    if (inF && (n._type === "Yield" || n._type === "YieldFrom")) ok = false;
    if (!inF && ((n._type === "Name" && n.id === fname && n.ctx?._type !== "Load") || ((n._type === "FunctionDef" || n._type === "AsyncFunctionDef" || n._type === "ClassDef") && n.name === fname) || (n._type === "alias" && (n.asname ?? n.name) === fname))) defs++;
    // (not into nested scopes' own yields)
    const nested = inF && (n._type === "FunctionDef" || n._type === "AsyncFunctionDef" || n._type === "Lambda" || n._type === "GeneratorExp" || n._type === "ClassDef");
    if (nested) return;
    for (const k of Object.keys(n)) if (k !== "_type") scan(n[k], inF || n === f);
  };
  scan(body, false);
  return ok && defs === 1;
}

// What may skip running code, folded over constants: used to tell whether a
// binding surely runs (whichReads, and renameInCell's initialization).
const COMPREHENSIONS = new Set(["ListComp", "SetComp", "GeneratorExp", "DictComp"]);
// (a constant's value, folded through not, unary minus, and/or and
// comparisons of numbers and strings; undefined when not known.  pyparse
// gives ints as BigInts, floats as numbers, None and ... as {name},
// bytes as byte arrays, imaginary numbers as {imag}: REACT-67BD-1, -2)
type K = { t: "bool" | "int" | "float" | "str" | "none" | "bytes" | "complex" | "ellipsis"; v: any };
const konst = (e: any): K | undefined => {
  if (e?._type === "Constant") {
    const v = e.value;
    if (typeof v === "boolean") return { t: "bool", v };
    if (typeof v === "bigint") return { t: "int", v };
    if (typeof v === "number") return { t: "float", v };
    // (pyparse's JavaScript string cannot tell two lone surrogates written
    // as escapes, '\ud800\udc00', from the character they pair to: such a
    // string, a pair in it and a surrogate escape on its lines, is not
    // known, REACT-8BB7-1)
    if (typeof v === "string") {
      return /[\ud800-\udbff][\udc00-\udfff]/.test(v) && surrogateEscape(e) ? undefined : { t: "str", v };
    }
    if (v && typeof v === "object" && v.name === "None") return { t: "none", v: null };
    if (v && typeof v === "object" && v.name === "Ellipsis") return { t: "ellipsis", v: null };
    if (v && typeof v === "object" && "imag" in v) return { t: "complex", v };
    if (v instanceof Uint8Array) return { t: "bytes", v };
    return undefined;
  }
  if (e?._type === "UnaryOp") {
    const x = konst(e.operand);
    if (!x) return undefined;
    if (e.op?._type === "Not") return { t: "bool", v: !truth(x) };
    if (e.op?._type === "USub" && (x.t === "int" || x.t === "float")) return { t: x.t, v: -x.v };
    return undefined;
  }
  if (e?._type === "BoolOp") {
    const xs = e.values.map(konst);
    if (xs.some((x: K | undefined) => !x)) return undefined;
    const and = e.op?._type === "And";
    return xs.find((x: K) => truth(x) !== and) ?? xs.at(-1);
  }
  if (e?._type === "Compare") {
    const xs = [e.left, ...e.comparators].map(konst);
    if (xs.some((x) => !x)) return undefined;
    for (let i = 0; i < e.ops.length; i++) {
      const c = compare(e.ops[i]._type, xs[i]!, xs[i + 1]!);
      if (c === undefined) return undefined;
      if (!c) return { t: "bool", v: false };
    }
    return { t: "bool", v: true };
  }
  return undefined;
};
const truth = (x: K): boolean =>
  x.t === "bool" ? x.v : x.t === "int" ? x.v !== 0n : x.t === "float" ? x.v !== 0 : x.t === "str" ? x.v !== "" :
  x.t === "none" ? false : x.t === "bytes" ? x.v.length > 0 : x.t === "complex" ? x.v.imag !== 0 || !!x.v.real : true;
// (an int as a BigInt, a bool as 0 or 1; a float as itself)
const num = (x: K): bigint | number | undefined => (x.t === "int" ? x.v : x.t === "bool" ? (x.v ? 1n : 0n) : x.t === "float" ? x.v : undefined);
const compare = (op: string, a: K, b: K): boolean | undefined => {
  let p = num(a), q = num(b);
  if (p !== undefined && q !== undefined) {
    // (an int and a float: exactly, only for ints a double holds exactly)
    if (typeof p !== typeof q) {
      const i = (typeof p === "bigint" ? p : q) as bigint;
      if (i > 2n ** 53n || i < -(2n ** 53n)) return undefined;
      p = Number(p); q = Number(q);
    }
    return ({ Lt: p < q, LtE: p <= q, Gt: p > q, GtE: p >= q, Eq: p === q, NotEq: p !== q } as Record<string, boolean>)[op];
  }
  // (by code point, as Python compares strings: REACT-DEEF-1)
  if (a.t === "str" && b.t === "str") {
    const c = [...a.v].map((ch) => ch.codePointAt(0)!), d = [...b.v].map((ch) => ch.codePointAt(0)!);
    let k = 0;
    while (k < c.length && k < d.length && c[k] === d[k]) k++;
    const r = k < c.length && k < d.length ? c[k] - d[k] : c.length - d.length;
    return ({ Lt: r < 0, LtE: r <= 0, Gt: r > 0, GtE: r >= 0, Eq: r === 0, NotEq: r !== 0 } as Record<string, boolean>)[op];
  }
  return undefined;
};
const known = (e: any, want: boolean) => { const x = konst(e); return x !== undefined && truth(x) === want; };
const nonEmpty = (it: any) => ["List", "Tuple", "Set"].includes(it?._type) && it.elts.length > 0 && !it.elts.some((e: any) => e._type === "Starred");
// (whether a loop's body may leave an iteration early, skipping what follows:
// a break or continue anywhere in it, conservatively, REACT-8C82-3)
const leaves = (n: any): boolean => !!n && typeof n === "object" && (Array.isArray(n) ? n.some(leaves) : n._type === "Break" || n._type === "Continue" || (!["FunctionDef", "AsyncFunctionDef", "ClassDef", "Lambda"].includes(n._type) && Object.keys(n).some((k) => k !== "_type" && leaves(n[k]))));
// (a statement that cannot raise before it binds: `x = 2`)
const safe = (st: any) => (st?._type === "Assign" || st?._type === "AnnAssign") && st.value?._type === "Constant" && [st.targets ?? [st.target]].flat().every((t: any) => t._type === "Name");
const mayskip = ([n, k]: [any, string], next: any) =>
  ((n._type === "If" || n._type === "IfExp") && k !== "test" && !(k === "body" && known(n.test, true)) && !(k === "orelse" && known(n.test, false))) ||
  (n._type === "BoolOp" && next && n.values.indexOf(next) > 0 && !n.values.slice(0, n.values.indexOf(next)).every((v: any) => known(v, n.op?._type === "And"))) ||
  (n._type === "Compare" && k === "comparators" && next && n.comparators.indexOf(next) > 0 &&
    !known({ _type: "Compare", left: n.left, ops: n.ops.slice(0, n.comparators.indexOf(next)), comparators: n.comparators.slice(0, n.comparators.indexOf(next)) }, true)) ||
  (n._type === "Assert" && k === "msg") ||
  ((n._type === "For" || n._type === "AsyncFor") && (k === "orelse" || ((k === "body" || k === "target") && !nonEmpty(n.iter)) || (k === "body" && leaves(n.body)))) ||
  (n._type === "While" && (k === "body" || k === "orelse")) ||
  ((n._type === "Try" || n._type === "TryStar") && k !== "finalbody" && !(k === "body" && safe(n.body[0]) && n.body[0] === next)) ||
  ((n._type === "With" || n._type === "AsyncWith") && k === "body") ||
  (n._type === "Match" && k === "cases" && !(konst(n.subject) !== undefined && next === n.cases[0] && !n.cases[0].guard &&
    ((n.cases[0].pattern?._type === "MatchValue" && compare("Eq", konst(n.cases[0].pattern.value) ?? { t: "none", v: null }, konst(n.subject)!) === true && konst(n.cases[0].pattern.value)?.t === konst(n.subject)?.t) ||
      (n.cases[0].pattern?._type === "MatchAs" && !n.cases[0].pattern.pattern)))) ||
  (COMPREHENSIONS.has(n._type) && k !== "iter0" && !n.generators.every((g: any) => nonEmpty(g.iter) && !g.ifs.length));
// (whether a binding runs whenever `from` does: nothing between them may skip it;
// `from` is a path index in s, or the point where s's and r's paths part)
// (a body reached through a test was reached with the test true: every
// operand of an `and`, or of a chained comparison, in it ran)
const surely = (s: Occurrence, from: number, r?: Occurrence) => {
  let start = from;
  const [n, k] = s.path[from] ?? [null, ""];
  if (r && n && k === "test" && (n._type === "If" || n._type === "While" || n._type === "IfExp") && r.path[from]?.[0] === n && r.path[from][1] === "body") {
    // (a true `and` makes each operand true, so an `and` or comparison in
    // one is true too; a true comparison only had its operands evaluated,
    // whatever they hold may have been skipped: REACT-67BD-3)
    start = from + 1;
    while (start < s.path.length && s.path[start][0]._type === "BoolOp" && s.path[start][0].op?._type === "And") start++;
    if (start < s.path.length && s.path[start][0]._type === "Compare") start++;
  }
  return !s.path.slice(start).some((e, i, rest) => mayskip(e, rest[i + 1]?.[0] ?? null));
};
const parting = (s: Occurrence, r: Occurrence) => {
  let j = 0;
  while (j < s.path.length && j < r.path.length && s.path[j][0] === r.path[j][0] && s.path[j][1] === r.path[j][1]) j++;
  return j;
};

function whichReads(occ: Occurrence[], first: Occurrence, body: any[] = []): Map<Occurrence, "old" | "new"> | null {
  const out = new Map<Occurrence, "old" | "new">();
  // (`from __future__ import annotations`: annotations are their source
  // text, which a rename would change)
  const futureAnnotations = body.some((st) => st._type === "ImportFrom" && st.module === "__future__" && st.names.some((a: any) => a.name === "annotations"));
  const before = (a: { line: number; col: number }, b: { line: number; col: number }) => a.line < b.line || (a.line === b.line && a.col < b.col);
  // Whether occurrence a runs before b: in Python's order of evaluation,
  // which is the source's except where a node evaluates a later field first
  // (REACT-75A8-2, -3): an assignment its value before its targets, a call
  // its positional and starred arguments before its keyword ones, a
  // conditional expression its test, a loop or comprehension its iterable,
  // := and a with item their value.
  const FIRST: Record<string, string[]> = {
    Assign: ["value", "targets"], AnnAssign: ["value", "target"], NamedExpr: ["value", "target"],
    For: ["iter", "target"], AsyncFor: ["iter", "target"], comprehension: ["iter", "target", "ifs"],
    ListComp: ["generators", "elt"], SetComp: ["generators", "elt"], GeneratorExp: ["generators", "elt"], DictComp: ["generators", "key", "value"],
    Call: ["func", "args", "keywords"], ClassDef: ["bases", "keywords"], IfExp: ["test", "body", "orelse"], withitem: ["context_expr", "optional_vars"],
  };
  // (an occurrence's path takes shortcuts that a use's does not: a
  // comprehension's first iterable as "iter0", its targets, later iterables
  // and conditions under "generators" with no comprehension node, a dict
  // comprehension's key and value both as "elt", defaults under "args" with
  // no arguments node; both made the AST's, REACT-156C-1)
  type At = { stmt: number; line: number; col: number; path: [any, string][] };
  const COMPS = new Set(["ListComp", "SetComp", "GeneratorExp", "DictComp"]);
  const canon = (o: At): [any, string][] => {
    const out: [any, string][] = [];
    o.path.forEach(([n, k], j) => {
      const next = o.path[j + 1]?.[0];
      // (the child the path goes on to: the next entry's node, or at its end the name itself)
      const is = (v: any) => v != null && (next ? v === next : v._type === "Name" && v.lineno === o.line && v.col_offset === o.col);
      const has = (v: any) => (Array.isArray(v) ? v.some(is) : is(v));
      if (k === "iter0") { out.push([n, "generators"], [n.generators[0], "iter"]); return; }
      if (COMPS.has(n._type) && k === "generators") {
        const g = n.generators.find((g: any) => has(g.target) || has(g.iter) || has(g.ifs));
        if (g) { out.push([n, k], [g, has(g.target) ? "target" : has(g.iter) ? "iter" : "ifs"]); return; }
      }
      if (n._type === "DictComp" && k === "elt") { out.push([n, has(n.key) ? "key" : "value"]); return; }
      if ((n._type === "FunctionDef" || n._type === "AsyncFunctionDef" || n._type === "Lambda") && k === "args" && next !== n.args && n.args) {
        out.push([n, k], [n.args, has(n.args.kw_defaults) ? "kw_defaults" : "defaults"]);
        return;
      }
      out.push([n, k]);
    });
    return out;
  };
  const runsBefore = (a0: At, b0: At) => {
    if (a0.stmt !== b0.stmt) return a0.stmt < b0.stmt;
    const a = { ...a0, path: canon(a0) }, b = { ...b0, path: canon(b0) };
    for (let j = 0; j < Math.min(a.path.length, b.path.length) && a.path[j][0] === b.path[j][0]; j++) {
      const n = a.path[j][0], ka = a.path[j][1], kb = b.path[j][1];
      if (ka !== kb) {
        const order = FIRST[n._type], ia = order ? order.indexOf(ka) : -1, ib = order ? order.indexOf(kb) : -1;
        if (ia >= 0 && ib >= 0) return ia < ib;
        break;
      }
      // (the same field: different elements of it run in the source's order)
      if (a.path[j + 1]?.[0] !== b.path[j + 1]?.[0]) break;
    }
    return before(a, b);
  };
  // Where the definition takes effect: where it is written, or, made in a
  // function's body (`global x`), where the cell calls that function (only
  // there: a definition in code that runs at another time, or maybe never,
  // a lazy generator's, cannot be placed)
  const df = deferredOf(first);
  // (`node`: a setter's call, whose arguments are evaluated before it runs)
  let at: { stmt: number; line: number; col: number; node?: any; path: [any, string][] } = first;
  let calls = 0;
  if (df) {
    const fname = df.kind === "callable" ? callableName(first, df) : null;
    const uses = fname ? usesOf(body, fname) : [];
    if (!fname || !uses.length || uses.some((u) => !u.once) || !plainSetter(df.node, fname, body)) return null;
    // (and the call reaches the store: a statement of the function's body
    // itself, after no return or raise)
    // (a def's own name is stored by the def statement itself: first.def)
    const i = first.path.findIndex(([n, key]) => n === df.node && key === "body");
    const st = first.path[i + 1]?.[0] ?? first.def;
    const k = df.node.body.indexOf(st);
    const COMPOUND = new Set(["If", "For", "AsyncFor", "While", "Try", "TryStar", "With", "AsyncWith", "Match"]);
    if (k < 0 || COMPOUND.has(st._type) || df.node.body.slice(0, k).some((b: any) => exits(b))) return null;
    // (and within it, the store is not after `and`/`or`, in a conditional
    // expression's branch, an assert's message, a later comparison operand,
    // or a comprehension's element, unless every iterable is a literal with
    // elements and nothing filters: REACT-98EB-4; and run more than once,
    // the comprehension may not read the name: its later iterations read
    // the new value, REACT-6748-2)
    const nonEmpty = (g: any) => !g.ifs.length && !g.is_async && ["List", "Tuple", "Set"].includes(g.iter._type) && g.iter.elts.length > 0 && !g.iter.elts.some((e: any) => e._type === "Starred");
    const repeats = (n: any) => n.generators.some((g: any) => g.iter.elts.length > 1);
    const readsIn = (n: any) => occ.some((o) => o !== first && o.path.some(([m]) => m === n));
    const mayNotRun = (n: any, key: string, next: any, nextKey: string | undefined) =>
      n._type === "GeneratorExp" || ((n._type === "ListComp" || n._type === "SetComp" || n._type === "DictComp") &&
        (key === "generators" ? !(next === n.generators[0] && nextKey === "iter") : !n.generators.every(nonEmpty) || (repeats(n) && readsIn(n))));
    if (first.path.slice(i + 1).some(([n, key], j, rest) => {
      const next = rest[j + 1]?.[0];
      return (n._type === "BoolOp" && next && n.values.indexOf(next) > 0) || (n._type === "IfExp" && key !== "test") || (n._type === "Assert" && key === "msg") ||
        mayNotRun(n, key, next, rest[j + 1]?.[1]) ||
        (n._type === "Compare" && key === "comparators" && next && n.comparators.indexOf(next) > 0);
    })) return null;
    at = uses.reduce((a, u) => (u.stmt < a.stmt || (u.stmt === a.stmt && runsBefore(u, a)) ? u : a));
    calls = uses.length;
  }
  const inside = (o: Occurrence, node: any) => o.path.some(([n]) => n === node);
  // (what a statement evaluates before binding: an assignment's value, a for
  // loop's iterable, a with item's expression, :='s value)
  // (the binding elsewhere in that statement than the part evaluated first:
  // one inside it, `v = x if (x := 2) else 0`, is placed by runsBefore)
  // (the cell's first binding an augmented assignment's target: renamed as
  // `xʹ2 = x; xʹ2 += ...`, the new name bound before the statement runs)
  const prefixed = first.path.length === 1 && first.path[0][0]._type === "AugAssign" && first.path[0][1] === "target";
  const evaluatedFirst = (o: Occurrence, first: Occurrence) => o.path.some(([n, key]) => {
    const elsewhere = inside(first, n) && !first.path.some(([m, k]) => m === n && k === key);
    // (an augmented assignment loads its target, and evaluates what the
    // target is made of, before its value: the value comes first only for
    // the binding of the target name itself, `x += x`, REACT-321C-1)
    // (not when the cell's first binding is that target at the top level:
    // `xʹ2 = x; xʹ2 += ...` binds the new name first, and the value reads it)
    const augStore = n._type === "AugAssign" && first.path.at(-1)?.[0] === n && first.path.at(-1)?.[1] === "target" && !prefixed;
    const firstPart = elsewhere && (((n._type === "Assign" || n._type === "AnnAssign") && key === "value") || (augStore && key === "value") ||
      ((n._type === "For" || n._type === "AsyncFor") && key === "iter") ||
      (n._type === "NamedExpr" && key === "value") ||
      (n._type === "withitem" && key === "context_expr"));
    // (and no := in that part binds the name before the read: after one,
    // `x += (x := 2) + x`, it reads the new value, REACT-C199-1)
    return firstPart && !occ.some((s) => s.store && s !== first && !s.global && s.path.some(([m, k]) => m === n && k === key) && runsBefore(s, o));
  });
  const LOOPS = new Set(["For", "AsyncFor", "While"]);
  // (a `global x` takes the name of the assignments in its function, if any)
  const globals = occ.filter((o) => o.global);
  // (the function whose body it is in: a default is the enclosing one's)
  const fnOf = (o: Occurrence) => [...o.path].reverse().find(([n, key]) => (n._type === "FunctionDef" || n._type === "AsyncFunctionDef" || n._type === "ClassDef") && key === "body")?.[0];
  // A read in a part of the cell that repeats (a loop's body or a while's
  // test, a comprehension's element, conditions and later iterables), run
  // in an iteration before a binding of the name there: the first
  // iteration reads what was bound before, later ones what that binding
  // stored, and no one name fits (REACT-F813-1, FEED-1, FEED-3).  Unless the
  // part runs at most once; or a binding there always runs before the read
  // in the iteration; or one before the part (in this cell) already gave
  // the new name, which every iteration then reads (FEED-2).  A
  // comprehension's first iterable, and a for loop's, run once.
  const literalOnce = (it: any) => ["List", "Tuple", "Set"].includes(it?._type) && it.elts.length <= 1 && !it.elts.some((e: any) => e._type === "Starred");
  const repeats = (n: any, k: string) =>
    ((n._type === "For" || n._type === "AsyncFor") && (k === "target" || k === "body") && !literalOnce(n.iter)) ||
    (n._type === "While" && (k === "test" || k === "body")) ||
    (COMPS.has(n._type) && k !== "iter0" && !n.generators.every((g: any) => literalOnce(g.iter)));
  const inRepeat = (o: Occurrence, R: any) => o.path.some(([n, k]) => n === R && repeats(n, k));
  // (whether a path entry may skip what is under it: a branch of an if (not
  // `if True`) or a conditional expression, a later operand of and/or or of
  // a chained comparison, an assert's message, a loop's body (unless over a
  // literal with elements), a try's body or handlers, a with's body, a
  // match's cases, a comprehension's body (unless over literals with
  // elements and no conditions): REACT-E17D-2, -3)
  // (a binding inside R runs in every iteration: nothing in R may skip it)
  const everyTime = (s: Occurrence, R: any) => surely(s, s.path.findIndex(([n]) => n === R) + 1);
  const plain = (o: Occurrence) => !o.global && !deferredOf(o);
  for (const r of occ) {
    if (r.store || !plain(r)) continue;
    // (a read after the cell's first binding in that same statement reads
    // the new name: some binding before it there must surely have run,
    // `(1 > 2 < (x := 10), x)` reads the previous x, REACT-E17D-2)
    if (r.stmt === first.stmt && runsBefore(first, r) && plain(first) && !occ.some((s) => s.store && plain(s) && s.stmt === r.stmt && runsBefore(s, r) && surely(s, parting(s, r), r))) return null;
    for (const [R, k] of r.path) {
      if (!repeats(R, k)) continue;
      const there = occ.filter((s) => s.store && plain(s) && inRepeat(s, R));
      if (!there.some((s) => s !== r && runsBefore(r, s))) continue;
      if (there.some((s) => runsBefore(s, r) && everyTime(s, R))) continue;
      // (an augmented assignment binds its target after its value)
      // (and one before R counts only if it surely ran: REACT-E17D-1)
      const boundBefore = (s: Occurrence) => (prefixed && s === first) ||
        (runsBefore(s, r) && surely(s, parting(s, r), r) && !(s.path.at(-1)?.[0]._type === "AugAssign" && s.path.at(-1)?.[1] === "target" && inside(r, s.path.at(-1)![0])));
      if (occ.some((s) => s.store && plain(s) && !inRepeat(s, R) && boundBefore(s))) continue;
      return null;
    }
  }
  for (const o of occ) {
    if (o.global) continue;
    if (o === first) { out.set(o, "new"); continue; }
    // in code that runs later than written (not the class or def defining
    // the name, below): an annotation is read when asked for, after; a
    // callable written after the definition runs after it; one written
    // before, if the cell uses it only after the definition, too; else
    // (used before, or kept nameless) it cannot be told
    const d = deferredOf(o);
    const inDef = first.def && o.path.some(([n]) => n === first.def);
    if (d && !inDef) {
      if (df && d.node === df.node) {
        // (the same function as the definition: in its order, with what an
        // assignment evaluates before binding; a read of the previous value
        // only if the function runs once: a second call reads the new one)
        const old = !o.store && (runsBefore(o, first) || evaluatedFirst(o, first));
        if (old && calls !== 1) return null;
        out.set(o, old ? "old" : "new");
        continue;
      }
      // (an annotation is read when asked for: written after the definition,
      // that is after it; before, it may be asked for before or after)
      if (d.kind === "annotation") {
        if (futureAnnotations || o.stmt <= at.stmt) return null;
        out.set(o, "new");
        continue;
      }
      if (o.stmt > at.stmt) { out.set(o, "new"); continue; }
      // (written before: decorators, a class's decorators, metaclass or
      // body may call it there, REACT-98EB-1)
      const encl = o.path.slice(0, o.path.findIndex(([n]) => n === d.node) + 1).map(([n]) => n);
      if (encl.some((n) => n.decorator_list?.length || (n._type === "ClassDef" && n.keywords?.length))) return null;
      if (encl.some((n, j) => n._type === "ClassDef" && n.body.includes(encl[j + 1]) && encl[j + 1].name && n.body.some((b: any) => b !== encl[j + 1] && mentions(b, [encl[j + 1].name])))) return null;
      const fname = callableName(o, d);
      if (!fname) return null;
      if (usesOf(body, fname).some((u) => u.stmt < at.stmt || (u.stmt === at.stmt && runsBefore(u, at)))) return null;
      out.set(o, "new");
      continue;
    }
    if (df && at.node && inside(o, at.node)) {
      // (the setter's arguments are evaluated before it runs, REACT-98EB-2;
      // not when they store the name or call anything, which may run the
      // setter or store it first, REACT-6748-1)
      if (o.store || hasCall([...at.node.args, ...at.node.keywords])) return null;
      out.set(o, "old");
      continue;
    }
    if (o.stmt > at.stmt || (o.stmt === at.stmt && o.store && !runsBefore(o, at))) { out.set(o, "new"); continue; }
    if (o.stmt < at.stmt) { out.set(o, "old"); continue; }
    if (df) { out.set(o, runsBefore(o, at) ? "old" : "new"); continue; }
    // the same statement
    // (a class's decorators, bases and body, a def's decorators, defaults
    // and annotations run before the name is bound: they read the previous
    // value; what runs later reads the new one: timing)
    const defIdx = first.def ? o.path.findIndex(([n]) => n === first.def) : -1;
    const t = defIdx >= 0 && (first.def._type === "ClassDef" || o.path[defIdx][1] !== "body" || first.def.decorator_list.length) ? timing(o, defIdx, first.def) : "later";
    if (t === "maybe") return null;
    const header = t === "now";
    if (header || evaluatedFirst(o, first)) { out.set(o, "old"); continue; }
    if (runsBefore(o, first)) {
      // (a loop's body repeats; a for loop's iterable runs once, REACT-F813-2)
      if (o.path.some(([n, k]) => LOOPS.has(n._type) && inside(first, n) && !((n._type === "For" || n._type === "AsyncFor") && k === "iter"))) return null;
      out.set(o, "old");
    } else out.set(o, "new");
  }
  for (const g of globals) {
    const f = fnOf(g);
    const store = occ.find((o) => o.store && !o.global && f && fnOf(o) === f);
    out.set(g, store ? out.get(store)! : g.stmt > first.stmt || (g.stmt === first.stmt && !before(g, first)) ? "new" : "old");
  }
  return out;
}

/** A page-order scoping initialization line (renameInCell): `to` is `from`'s value, if `from` is bound. */
// (no name of the cell's is read but `from`: a user's hasattr or __import__
// would be called, and the graph would see them read, REACT-8C82-2)
// (and `from` is read in a lambda, another scope: a `global x` outside any
// function may follow, which a use of x before it would make an error)
// (a line split for an initialization, `"doc"; print(x)`, ends so; the
// statement after the split is the line after the initialization lines)
const SPLIT = "# page-order scoping: the line goes on after the next";
export const initLine = (to: string, from: string) => `if '${from}' in (lambda: 0).__globals__ or '${from}' in (lambda: 0).__builtins__: ${to} = (lambda: ${from})()  # page-order scoping`;

/**
 * The initialization lines page-order scoping put in a cell (after its
 * docstring and __future__ imports): the code without them, and for each
 * the [new, previous] names, how many of the cell's lines come before it,
 * and, where it was put inside a line (split there), the UTF-8 column there
 * of the statement it goes before.  pyjs runs them as statements there, so
 * its line numbers are the cell's as written.
 */
export function takeInitLines(code: string): { code: string; inits: [string, string, number, number?][] } {
  // (the lexer takes a U+FEFF off the start: its lines and columns are of the text after it, #17782)
  if (code.charCodeAt(0) === 0xfeff && code.charCodeAt(1) !== 0xfeff) {
    const r = takeInitLines(code.slice(1));
    return { code: "\ufeff" + r.code, inits: r.inits };
  }
  const inits: [string, string, number, number?][] = [];
  const N = "[\\p{L}_][\\p{L}\\p{N}\\p{Mn}\\p{Mc}_\\u02b9]*";
  const re = new RegExp(`^if '(${N})' in \\(lambda: 0\\)\\.__globals__ or '\\1' in \\(lambda: 0\\)\\.__builtins__: (${N}) = \\(lambda: \\1\\)\\(\\)  # page-order scoping$`, "u");
  const kept: string[] = [];
  const lines = code.split("\n");
  let joining: string | null = null; // the first part of a split line
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], m = re.exec(line);
    if (m) {
      inits.push(joining !== null ? [m[2], m[1], kept.length + 1, bytesLen(joining)] : [m[2], m[1], kept.length]);
      continue;
    }
    if (joining !== null) { kept.push(joining + line); joining = null; continue; }
    if (line.endsWith(SPLIT) && re.test(lines[i + 1] ?? "")) { joining = line.slice(0, -SPLIT.length); continue; }
    kept.push(line);
  }
  if (joining !== null) kept.push(joining);
  return inits.length ? { code: kept.join("\n"), inits } : { code, inits };
}

/**
 * Whether a cell has a quoted annotation (a forward reference, `y: "x"`)
 * naming `name` where Python may evaluate it: a class's or a module's
 * annotation of a simple name, or a function's signature.  get_type_hints
 * resolves its text in the module's globals, the name as written, which
 * renaming the definitions leaves at the old one, and renaming the text
 * changes the text: such notebooks are refused (REACT-9848-1).  A string in
 * `Literal[...]` is data; annotations in a function's body, or of an
 * attribute or an item, are never evaluated.
 */
export function forwardRefers(code: string, name: string, mode: Mode = "python"): boolean {
  if (isTranslated(mode) || !code.includes(name)) return false;
  let tree: any;
  try {
    const masked = maskMagics(code, null) ?? code;
    tree = parse(mode === "sage" ? preparse(masked) : masked, "exec");
  } catch {
    return false;
  }
  const word = new RegExp(`(?<![\\p{L}\\p{N}_])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}\\p{Mn}\\p{Mc}_])`, "u");
  const literal = (n: any) => n?._type === "Subscript" && ((n.value?._type === "Name" && n.value.id === "Literal") || (n.value?._type === "Attribute" && n.value.attr === "Literal"));
  // (the strings of an annotation, but those in Literal[...])
  const names = (n: any): boolean => {
    if (!n || typeof n !== "object") return false;
    if (Array.isArray(n)) return n.some(names);
    if (n._type === "Constant") return typeof n.value === "string" && word.test(n.value);
    if (literal(n)) return false;
    return Object.keys(n).some((k) => k !== "_type" && names(n[k]));
  };
  let found = false;
  const walk = (n: any, inFunction: boolean): void => {
    if (found || !n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((x) => walk(x, inFunction));
    switch (n._type) {
      case "FunctionDef": case "AsyncFunctionDef": case "Lambda": {
        const a = n.args;
        if (n._type !== "Lambda" && (names(n.returns) || (a && names([...a.posonlyargs, ...a.args, ...a.kwonlyargs, a.vararg, a.kwarg].filter(Boolean).map((x: any) => x.annotation))))) { found = true; return; }
        walk([n.decorator_list, a?.defaults, a?.kw_defaults], inFunction);
        walk(n.body, true);
        return;
      }
      case "ClassDef":
        walk([n.decorator_list, n.bases, n.keywords], inFunction);
        walk(n.body, false);
        return;
      case "AnnAssign":
        if (!inFunction && n.simple && n.target?._type === "Name" && names(n.annotation)) { found = true; return; }
        walk([n.target, n.value], inFunction);
        return;
    }
    for (const k of Object.keys(n)) if (k !== "_type") walk(n[k], inFunction);
  };
  walk(tree.body, false);
  return found;
}

/**
 * Rename global `name` to `to` in a cell's source.  `from`: "all" renames
 * every occurrence (a cell reading the renamed definition); "definition"
 * keeps the occurrences before the cell first binds the name, and the reads
 * in the statement that binds it (`x = x + 1` -> `x_2 = x + 1`).  Returns the
 * new source, or null if it cannot be done reliably (Magma; a MATLAB cell
 * src/rename-matlab.ts refuses; a Sage cell
 * whose occurrences do not correspond after preparsing; a syntax error).
 */
// IPython's line magics and shell lines (`%autoreload 2`, `!pip install x`), as a notebook runs them: kept as written;
// for the parse, each is a statement of its own indentation and length (`0` and spaces), so every other position is
// the same.  A cell magic (`%%time`), or one naming `name` (its code would not be renamed), is null: refused.
function maskMagics(source: string, name: string | null): string | null {
  if (/^\s*%%/.test(source)) return null;
  const word = name === null ? null : new RegExp(`(?<![\\p{L}\\p{N}_])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}\\p{Mn}\\p{Mc}_\u02b9])`, "u");
  let refused = false;
  const lines = source.split("\n").map((l) => {
    const m = /^(\s*)[%!](?!=)/.exec(l);
    if (!m) return l;
    if (word?.test(l)) refused = true;
    return (m[1] + "0").padEnd(l.length, " ");
  });
  return refused ? null : lines.join("\n");
}

export function renameInCell(source: string, name: string, to: string, opts: { mode?: Mode; from?: "all" | "definition"; before?: string; rebound?: boolean; octave?: boolean; types?: Set<string> } = {}): string | null {
  // (the lexer takes a U+FEFF off the start of a source: its columns on the first line are of the text after it, #17782)
  if (source.charCodeAt(0) === 0xfeff && opts.mode !== "matlab" && opts.mode !== "magma") {
    if (source.charCodeAt(1) === 0xfeff) return null; // (only one is taken off: a second is a syntax error)
    const r = renameInCell(source.slice(1), name, to, opts);
    return r === null ? null : "\ufeff" + r;
  }
  // (MATLAB in its own tokens: src/rename-matlab.ts; Magma is not renamed yet)
  if (opts.mode === "matlab") return renameMatlabCell(source, name, to, opts);
  if (isTranslated(opts.mode)) return null;
  const masked = maskMagics(source, name);
  if (masked === null) return null;
  const analyzed = opts.mode === "sage" ? preparse(masked) : masked;
  let tree: any;
  try {
    tree = parse(analyzed, "exec");
  } catch {
    return null;
  }
  const aLines = analyzed.split("\n");
  let occ = occurrences(tree, name, aLines, opts.types);
  // each occurrence's new name: `to`, or (from the definition) `before` for those before it
  const target = new Map<Occurrence, string>();
  let prefix: { line: number; text: string } | null = null;
  // (`split`: the line `after` is split at this character, the initialization between)
  let marker: { after: number; text: string; split?: number } | null = null;
  if (opts.from === "definition") {
    // (the first that binds: a bare annotation, `x: int`, binds nothing, REACT-8C82-4)
    const bare = (o: Occurrence) => o.path.at(-1)?.[0]._type === "AnnAssign" && o.path.at(-1)?.[1] === "target" && o.path.at(-1)?.[0].value == null;
    const first = occ.find((o) => o.store && !bare(o)) ?? occ.find((o) => o.store);
    if (!first) return source;
    const old = opts.before ?? name;
    SOURCE = aLines;
    FUTURE = tree.body.some((st: any) => st._type === "ImportFrom" && st.module === "__future__" && st.names.some((a: any) => a.name === "annotations"));
    // The cell's first binding may not run (under an if, in a loop, a try,
    // a skipped :=; or in a function the analysis cannot follow): the new
    // name starts as the previous value, and every occurrence is the new
    // name, which then holds exactly what Python's x would (William,
    // October 12: a skipped redefinition left the new name unbound).  The
    // initialization is a line of its own, binding the new name only if the
    // previous one is bound (a global or a builtin; else it stays unbound, as
    // Python's would), which pyjs's session takes out of the text and runs
    // on the first statement's line, so the cell's line numbers are kept;
    // the graph sees the read of the previous name.
    const plainFirst = !first.global && deferredOf(first) === null;
    // (not where annotations naming it are kept as their text, which
    // renaming would change: REACT-8C82-1)
    const canInit = !(FUTURE && occ.some((o) => deferredOf(o)?.kind === "annotation"));
    // (a cell whose only binding is a bare annotation keeps the value: the
    // new name starts as the previous one, REACT-5EE9-2)
    // (and so does one whose only bindings are annotations, wherever they
    // are: `(x): int` in a function declaring x global, REACT-D304-1)
    let init = canInit && ((plainFirst && !surely(first, 0)) || bare(first));
    let reads = init ? null : whichReads(occ, first, tree.body);
    // (a binding in a function the analysis cannot place: initialized too)
    if (!init && !reads && !plainFirst && canInit) init = true;
    if (!init && !reads) return null;
    for (const o of occ) target.set(o, !init && reads!.get(o) === "old" ? old : to);
    // (a `global x` outside any function, which does nothing, keeps its name:
    // as `global xʹ2` after the initialization it would be an error, an
    // assignment before the global declaration, REACT-8C82-1)
    // (but only where the cell as written is valid: a module's `global x`
    // after a use of x there, or a binding but an import, or `x` annotated,
    // is a SyntaxError in Python, which renamed as `global xʹ2` it stays,
    // REACT-5EE9-3; not in a function's, a lambda's or a comprehension's
    // body, nor an annotation of something else, evaluated later, D2C5-1)
    const nested = (o: Occurrence) => o.path.some(([n, k]) => ((BINDING_TYPES.has(n._type) || n._type === "Lambda") && k === "body") || (COMPREHENSIONS.has(n._type) && k !== "iter0"));
    // (`(x): int`, not simple and without a value, neither binds nor annotates x, D304-1)
    const parenthesized = (o: Occurrence) => { const [n, k] = o.path.at(-1) ?? [null, ""]; return n?._type === "AnnAssign" && k === "target" && !n.simple && n.value == null; };
    const counts = (o: Occurrence) => !o.global && !nested(o) && !parenthesized(o) && deferredOf(o)?.kind !== "annotation" && !o.path.some(([n]) => n._type === "Import" || n._type === "ImportFrom");
    const usedBefore = (g: Occurrence) => occ.some((o) => counts(o) && (o.line < g.line || (o.line === g.line && o.col < g.col)));
    if (init) for (const o of occ) if (o.global && !nested(o) && !usedBefore(o)) target.set(o, name);
    // (after the module's prologue, its docstring and __future__ imports,
    // which must come first: REACT-8C82-1)
    if (init) {
      let k = 0;
      if (tree.body[0]?._type === "Expr" && tree.body[0].value?._type === "Constant" && typeof tree.body[0].value.value === "string") k++;
      while (tree.body[k]?._type === "ImportFrom" && tree.body[k].module === "__future__") k++;
      // (the prologue's logical line: its physical lines go on while one
      // ends with a `\` outside a comment)
      const next = tree.body[k], last = tree.body[k - 1];
      // (a line may end with \r\n: D304-2)
      const goesOn = (text: string) => text.replace(/#.*/, "").replace(/\r$/, "").endsWith("\\");
      let end = last?.end_lineno ?? 0;
      if (last) for (let t = byteSlice(aLines[end - 1], last.end_col_offset); end < aLines.length && goesOn(t); t = aLines[end++]);
      // (a statement after the prologue on its logical line, `"doc"; print(x)`,
      // maybe after a `\`: the line is split there, REACT-5EE9-1, D2C5-2)
      if (last && next && next.lineno <= end) {
        if (aLines[next.lineno - 1] !== source.split("\n")[next.lineno - 1]) return null; // (Sage, preparsed differently)
        marker = { after: next.lineno, text: initLine(to, old), split: byteSlice(aLines[next.lineno - 1], 0, next.col_offset).length };
      } else marker = { after: end, text: initLine(to, old) };
    }
    // `x += 1` defining the new x: `xʹ2 = x; xʹ2 += 1` (at the top level only)
    const aug = first.path.at(-1);
    if (!init && aug?.[0]._type === "AugAssign" && aug[1] === "target") {
      const st = aug[0];
      if (first.path.length !== 1 || st.col_offset !== 0) return null;
      prefix = { line: st.lineno, text: `${to} = ${old}; ` };
    }
  } else for (const o of occ) target.set(o, to);
  // (an annotation's target names its key in a module's __annotations__,
  // whatever the value is stored under: a bare one keeps its name, and
  // `x: int = v` becomes `x: int; xʹ2 = v`, below, REACT-72DC-2)
  if (forwardRefers(source, name, opts.mode)) return null;
  const annotated = (o: Occurrence): any => {
    const [st, k] = o.path.at(-1) ?? [null, ""];
    if (st?._type !== "AnnAssign" || k !== "target" || !st.simple) return null;
    return o.path.some(([p, key]) => key === "body" && (p._type === "FunctionDef" || p._type === "AsyncFunctionDef" || p._type === "ClassDef")) ? null : st;
  };
  for (const o of occ) if (annotated(o) && !annotated(o).value) target.set(o, name);
  // (with `from __future__ import annotations` an annotation is its text,
  // and get_type_hints resolves that text: renaming it changes the one,
  // not renaming it the other, REACT-8C82-1, REACT-72DC-1)
  const future = tree.body.some((st: any) => st._type === "ImportFrom" && st.module === "__future__" && st.names.some((a: any) => a.name === "annotations"));
  // (whether a function's or a statement's annotation holds it, at any depth)
  const inAnnotation = (o: Occurrence) => o.path.some(([n, k]) => (n._type === "AnnAssign" && k === "annotation") || ((n._type === "FunctionDef" || n._type === "AsyncFunctionDef") && (k === "annotations" || k === "returns")));
  if (future && occ.some((o) => target.get(o) !== name && inAnnotation(o))) return null;
  // (Sage: the line as preparsed is not the line as written)
  if (opts.mode === "sage" && occ.some((o) => annotated(o)?.value && target.get(o) !== name)) return null;
  if (occ.some((o) => o.maybe && target.get(o) !== name)) return null;
  occ = occ.filter((o) => target.get(o) !== name);
  if (!occ.length && !prefix && !marker) return source;
  if (occ.some((o) => o.alias === null && target.get(o) !== name)) return null;
  const lines = source.split("\n");
  // positions in the original source: the same for Python; for Sage, the
  // k-th occurrence of the name on a line, as a whole word outside strings
  // and comments, if the counts agree
  const byLine = new Map<number, Occurrence[]>();
  for (const o of occ) (byLine.get(o.line) ?? byLine.set(o.line, []).get(o.line)!).push(o);
  // (insertions at the end of an annotated assignment, on its last line:
  // below; that line is rewritten too)
  const extra = new Map<number, [number, number, string][]>();
  if (opts.mode !== "sage") {
    for (const o of occ) {
      const st = annotated(o);
      if (!st?.value) continue;
      const endText = lines[st.end_lineno - 1];
      if (endText === undefined || st.annotation.lineno !== o.line || st.annotation.end_lineno !== o.line) return null;
      const at = byteSlice(endText, 0, st.end_col_offset).length;
      (extra.get(st.end_lineno) ?? extra.set(st.end_lineno, []).get(st.end_lineno)!).push([at, at, `; ${name}: ${byteSlice(lines[o.line - 1], st.annotation.col_offset, st.annotation.end_col_offset)}`]);
      if (!byLine.has(st.end_lineno)) byLine.set(st.end_lineno, []);
    }
  }
  // (Sage: the spans in the cell as written and as preparsed, each line's)
  const origSpans = opts.mode === "sage" ? wordSpans(source, name) : null, anaSpans = opts.mode === "sage" ? wordSpans(aLines.join("\n"), name) : null;
  for (const [ln, os] of byLine) {
    const text = lines[ln - 1];
    if (text === undefined) return null;
    let spans: [number, number][] = [];
    const reps: [number, number, string][] = [];
    if (opts.mode === "sage") {
      if (aLines.length !== lines.length) return null;
      const orig = origSpans![ln - 1], ana = anaSpans![ln - 1];
      const targets = new Set(os.map((o) => target.get(o)));
      if (orig.length !== ana.length) {
        // the preparser added occurrences (`K.<a> = ...` is `K = ...; (a,) =
        // K._first_ngens(1)`): if they all get the same name, every one on
        // the line as written does (there are no others to keep); only on such
        // a line: elsewhere the scan missed one, and renaming the others would
        // leave it reading the old value (`[1..r]`, #5499 review)
        if (targets.size !== 1 || os.some((o) => o.alias) || ana.length !== os.length || !/\.\s*</.test(text)) return null;
        reps.push(...orig.map(([a, b]) => [a, b, [...targets][0]!] as [number, number, string]));
        os.length = 0;
      } else {
        // (each span's byte column, in one pass: not a slice from the line's start per occurrence, quadratic on a
        // line of many, #5499 review)
        const aText = aLines[ln - 1], at = new Map<number, number>();
        let col = 0, from = 0;
        ana.forEach(([s], i) => { col += bytesLen(aText.slice(from, s)); from = s; at.set(col, i); });
        spans = os.map((o) => {
          const i = at.get(o.col);
          return i === undefined ? null : orig[i];
        }).filter((x): x is [number, number] => x !== null);
        if (spans.length !== os.length) return null;
      }
    } else {
      spans = os.map((o) => [byteSlice(text, 0, o.col).length, byteSlice(text, 0, o.end).length]);
      // (`x: int = v`: the key stays x, the value goes to the new name,
      // assigned first as Python does: `xʹ2 = v; x: int`, from the `=` itself,
      // so the value keeps its grouping, REACT-EA5D-1, 2)
      for (let i = 0; i < os.length; i++) {
        const st = annotated(os[i]);
        if (!st?.value) continue;
        const annEnd = byteSlice(text, 0, st.annotation.end_col_offset).length;
        const eq = /^[\s)]*=/.exec(text.slice(annEnd));
        if (!eq) return null;
        const end = annEnd + eq[0].length;
        if (os.some((o, j) => j !== i && spans[j][0] < end && spans[j][1] > spans[i][0])) return null;
        reps.push([spans[i][0], end, `${target.get(os[i])} =`]);
        spans[i] = [-1, -1];
      }
    }
    // (with the occurrence's replacement: `x as to` for an import of x)
    reps.push(...spans.flatMap(([s, e], i) => { if (s < 0) return []; const t = target.get(os[i])!; return [[s, e, os[i].alias ? `${os[i].alias} as ${t}` : t] as [number, number, string]]; }), ...(extra.get(ln) ?? []));
    reps.sort((a, b) => b[0] - a[0]);
    let t = text;
    for (const [s, e, r] of reps) t = t.slice(0, s) + r + t.slice(e);
    lines[ln - 1] = t;
  }
  if (prefix) lines[prefix.line - 1] = prefix.text + lines[prefix.line - 1];
  if (marker?.split !== undefined) {
    const t = lines[marker.after - 1];
    lines.splice(marker.after - 1, 1, t.slice(0, marker.split) + SPLIT, marker.text, t.slice(marker.split));
  } else if (marker) lines.splice(marker.after, 0, marker.text);
  const result = lines.join("\n");
  // (and it is still Python: a rewrite that is not is refused, never
  // returned broken, REACT-EA5D-1)
  try {
    const check = maskMagics(result, null);
    if (check === null) return null;
    parse(opts.mode === "sage" ? preparse(check) : check, "exec");
  } catch {
    return null;
  }
  return result;
}

// The spans of `name` as a whole word in each line of a cell (by line, from
// the line's start), outside strings and comments and not as an attribute
// (`.name`; but `[1..name]`, Sage's range, reads it); in an f-string's (or
// t-string's) replacement fields too, which are code (`f"{x!r:>{w}}"`, `{{`
// and `}}` being text, and PEP 701's nested quotes, `f"{d["k"]}"`), #5499.
// (The whole cell at once: a line may start inside a triple-quoted string.)
function wordSpans(text: string, name: string): [number, number][][] {
  const found: [number, number][] = [];
  scanCode(text, 0, name, found, false);
  const out: [number, number][][] = [[]];
  let start = 0, k = 0;
  for (let j = 0; j <= text.length; j++) {
    for (; k < found.length && found[k][0] < j; k++) out[out.length - 1].push([found[k][0] - start, found[k][1] - start]);
    if (text[j] === "\n") { out.push([]); start = j + 1; }
  }
  return out;
}

// (names of any script; a number's digits and letters, `0x1f`, `1e5`, `2j`,
// are not names, and its `.` is not one before another: `1..n`)
const WORD = /[\p{L}_][\p{L}\p{N}\p{Mn}\p{Mc}_]*/uy, NUMBER = /\d(?:\w|\.(?!\.))*/y, KWARG = /[ \t]*=(?!=)/y;

// wordSpans' scan of code from `i`: to the text's end, or (`field`) to the
// end of an f-string field's expression (a `}`, `:` or `!` outside
// brackets), returning where it stopped.
function scanCode(line: string, i: number, name: string, out: [number, number][], field: boolean): number {
  let depth = 0;
  while (i < line.length) {
    const c = line[i];
    if (c === "#") {
      i = line.indexOf("\n", i);
      if (i < 0) return line.length;
      continue;
    }
    if (c === "'" || c === '"') {
      i = scanString(line, i, "", name, out);
      continue;
    }
    WORD.lastIndex = i;
    const w = WORD.exec(line);
    if (w) {
      const end = i + w[0].length;
      // (a string's prefix: r, u, b, f, t and their pairs, in either case)
      if ((line[end] === "'" || line[end] === '"') && /^(?:[rR]?[bBfFtT]|[bBfFtT][rR]|[rRuU])$/.test(w[0])) {
        i = scanString(line, end, w[0], name, out);
        continue;
      }
      KWARG.lastIndex = end;
      // (not an attribute, nor a keyword argument: f(name=...))
      if (w[0] === name && (line[i - 1] !== "." || line[i - 2] === ".") && !(KWARG.test(line) && /[(,]/.test(line[before(line, i)]))) out.push([i, end]);
      i = end;
      continue;
    }
    NUMBER.lastIndex = i;
    if (NUMBER.test(line)) {
      i = NUMBER.lastIndex;
      continue;
    }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      if (field && depth === 0) return i;
      depth--;
    } else if (field && depth === 0 && (c === ":" || (c === "!" && line[i + 1] !== "="))) return i;
    i++;
  }
  return i;
}

// The index of the last character before `i` that is not a space or a tab (-1 if none).
function before(line: string, i: number): number {
  while (--i >= 0 && (line[i] === " " || line[i] === "\t"));
  return i;
}

// A backslash's escape at `i` in an f-string's text (or a format spec):
// the index after it.  (`\{` and `\}` are a backslash and a brace, raw or not; `\N{...}` one
// character; `\` and a newline go on to the next line.)
function escapeEnd(line: string, i: number, raw: boolean, fields: boolean): number {
  if (fields && (line[i + 1] === "{" || line[i + 1] === "}")) return i + 1;
  if (fields && !raw && line.startsWith("N{", i + 1)) {
    const e = line.slice(i, i + 200).search(/[}\n]/);
    return e < 0 || line[i + e] === "\n" ? i + 2 : i + e + 1;
  }
  return i + 2;
}

// wordSpans' scan of a string literal whose quote is at `i` (after its
// prefix): returns the index after it (or where the line ends a one-quote
// string unclosed); an f-string's (or t-string's) fields are scanned as code.
function scanString(line: string, i: number, prefix: string, name: string, out: [number, number][]): number {
  const q = line.startsWith(line[i].repeat(3), i) ? line[i].repeat(3) : line[i];
  const raw = /[rR]/.test(prefix), fields = /[fFtT]/.test(prefix);
  i += q.length;
  while (i < line.length && !line.startsWith(q, i) && !(q.length === 1 && line[i] === "\n")) {
    const c = line[i];
    if (c === "\\") i = escapeEnd(line, i, raw, fields);
    else if (fields && (c === "{" || c === "}")) i += line[i + 1] === c ? 2 : c === "{" ? scanField(line, i + 1, q, raw, name, out) - i : 1;
    else i++;
  }
  return line.startsWith(q, i) ? i + q.length : Math.min(i, line.length);
}

// An f-string field from after its `{`: its expression, a `!r` conversion and a
// format spec, whose own fields (`{x:>{w}}`) are code and whose escapes
// (`\"`) are text; returns the index after its `}` (or where the string's
// quote, or for a one-quote string the line, ends it).
function scanField(line: string, i: number, q: string, raw: boolean, name: string, out: [number, number][]): number {
  i = scanCode(line, i, name, out, true);
  if (line[i] === "!") i += 2;
  if (line[i] === ":") {
    i++;
    while (i < line.length && line[i] !== "}" && !line.startsWith(q, i) && !(q.length === 1 && line[i] === "\n"))
      i = line[i] === "{" ? scanField(line, i + 1, q, raw, name, out) : line[i] === "\\" ? escapeEnd(line, i, raw, true) : i + 1;
  }
  return line[i] === "}" ? i + 1 : i;
}

/**
 * The renames that give `name` one defining cell, keeping the meaning of the
 * cells in page order: each later cell defining it gets a new name (name_2,
 * name_3, ...), and the cells below it read that one, until the next.
 * `cells`: the code cells in page order, with whether each defines and reads
 * `name`; `taken`: names in use.  Returns the new sources (by id) or null.
 */
export function renameRedefinitions(
  cells: { id: string; code: string; defines: boolean; soft?: boolean; reads: boolean }[],
  name: string,
  taken: Set<string>,
  mode: Mode = "python",
  sep = "_",
  octave = false,
): Map<string, string> | null {
  // (a Python or Sage cell as it runs: its common leading indent removed, IPython's, as its analysis reads it; the
  // renamed code runs so, Codex round 1 on #10795)
  // (the dedent only, which keeps line ends as they are: a cell with no common indent is kept exactly as written, and
  // an indented one keeps its CRLF line ends too; the run reads them as \n, cellIndent)
  if (mode === "python" || mode === "sage") cells = cells.map((c) => ({ ...c, code: leadingIndent(c.code) }));
  // (a quoted annotation naming it, in any cell, resolves to the global as
  // written: refused, REACT-9848-1)
  if (cells.some((c) => forwardRefers(c.code, name, mode))) return null;
  // (renaming starts at the second definition: a cell before it keeps the name and is not touched, so what refuses only a
  // renamed cell (a symbolic function's argument, a var() call rebinding it) does not count there, B1303 re-land)
  // (from the second hard definition: a soft one, a name only Sage's var() or function() binds (`f(x) = ...`, #5436),
  // yields to the ordinary ones; it reads the name above that, and is a definition from there on, #5608 with #5436)
  const defs = cells.map((c, i) => (c.defines && !c.soft ? i : -1)).filter((i) => i >= 0);
  const renamedFrom = defs.length > 1 ? defs[1] : cells.length;
  cells = cells.map((c, i) => (c.soft && c.defines && i < renamedFrom ? { ...c, defines: false } : c));
  if (cells.some((c, i) => renameUnsafe(c.code, name, mode, i >= renamedFrom, taken))) return null;
  // (MATLAB: a cell after the second definition that lists the workspace or reaches it by a computed name sees the
  // renamed spellings, even one that never names it: refused, Codex round 1 on #9253)
  // (MATLAB: a cell that makes isfield, strcmp and the like its own: their string arguments may reach a variable by
  // name in any cell, the Codex review of #7560 round 2)
  const rebound = mode === "matlab" && cells.some((c) => matlabRebindsFieldOnly(c.code, octave));
  if (mode === "matlab" && cells.some((c, i) => i >= renamedFrom && (matlabReachesWorkspace(c.code, octave) || matlabNamesInWorkspace(c.code, name, rebound, octave)))) return null;
  // (Sage: a notebook that binds its own var (a def, an assignment, an import, read in its tree): its calls are not
  // Sage's, and cannot be told apart, B1303-12; a cell that only reads the name but calls var('x') rebinds it, B1303
  // review 6)
  if (mode === "sage" && cells.some((c, i) => bindsVar(c.code) || (i >= renamedFrom && !c.defines && varCalls(c.code, name).length > 0))) return null;
  // (the classes the notebook surely makes by `type`: a class body with other bases may read a metaclass's name, #5497)
  const types = isTranslated(mode) ? undefined : typeClasses(notebookTrees(cells.map((c) => c.code), mode));
  const out = new Map<string, string>();
  let current = name, k = 1, seen = false;
  const fresh = () => {
    let n: string;
    do n = `${name}${sep}${++k}`;
    // The notebook's taken set includes identifiers in every cell, even
    // later ones. Reserve the runtime spelling as well as the graph name.
    while (taken.has(n) || (octave && taken.has(octaveName(n))));
    taken.add(n);
    return n;
  };
  for (const c of cells) {
    if (c.defines && seen) {
      const to = fresh();
      // its reads before its definition are of the previous name (one pass: a Sage
      // cell is mapped back through the preparser by the original name)
      let code = renameInCell(c.code, name, to, { mode, octave, rebound, from: "definition", types, ...(current === name ? {} : { before: current }) });
      if (code === null) return null;
      if (code === c.code && mode === "sage") code = renameVar(c.code, name, to, current, types);
      if (code === null || code === c.code) return null;
      // (Sage: var('x') also sets the global x, the first definition's: SR.var does not. Only a call that is the whole
      // value of a top-level assignment (`xʹ2 = var('x')`), or a whole top-level statement (given its targets), is the
      // definition's: any other, under an if, in an expression, or a shadowed `var`, binds x itself or is not Sage's:
      // not renamable, B1303-9, 10, Codex round 1 item 3)
      if (mode === "sage") code = varCallsBound(code, name, to);
      if (code === null) return null;
      if (mode === "sage") code = srVar(code, name);
      out.set(c.id, code);
      current = to;
    } else if (c.defines) {
      seen = true;
    } else if (c.reads && current !== name) {
      const code = renameInCell(c.code, name, current, { mode, octave, rebound, types });
      if (code === null) return null;
      out.set(c.id, code);
    }
  }
  return out;
}

// The module trees of a notebook's Python or Sage cells (a syntax error runs nothing: none), or null if a cell has a magic
// or a shell line (or is a cell magic's), which may bind anything.
function notebookTrees(codes: string[], mode: Mode): any[] | null {
  const trees: any[] = [];
  const tree = (code: string): any => { try { return parse(mode === "sage" ? preparse(code) : code, "exec"); } catch { return null; } };
  for (const code of codes) {
    // (a `%` line continuing an expression or in a string is Python's, not a magic: only a cell Python cannot read as
    // written but can with its magics masked has them, #5497 review 3)
    const t = tree(code);
    if (t) { trees.push(t); continue; }
    const masked = maskMagics(code, null);
    if (masked === null || (masked !== code && tree(masked))) return null;
  }
  return trees;
}

// A Sage cell defining the name only by `var('x')` on a line of its own:
// `xʹ2 = SR.var('x')` (which binds it without setting the global x); its
// earlier reads, of the previous name, renamed.  Null if it is not that simple.
function renameVar(source: string, name: string, to: string, before: string, types?: Set<string>): string | null {
  const lines = source.split("\n");
  const re = new RegExp(`^(\\s*)var\\(\\s*(['"])${name}\\2\\s*\\)\\s*$`);
  const i = lines.findIndex((l) => re.test(l));
  if (i < 0 || /^\s/.test(lines[i])) return null;
  let head = lines.slice(0, i).join("\n"), tail = lines.slice(i + 1).join("\n");
  if (before !== name && head) {
    const h = renameInCell(head, name, before, { mode: "sage", types });
    if (h === null) return null;
    head = h;
  }
  if (tail) {
    const t = renameInCell(tail, name, to, { mode: "sage", types });
    if (t === null) return null;
    tail = t;
  }
  return [...(i ? [head] : []), `${to} = SR.var(${JSON.stringify(name)})`, ...(i + 1 < lines.length ? [tail] : [])].join("\n");
}

// Whether a parsed tree has a `var(...)` call (Sage's: not under a function whose own var it is) that may bind the
// name where the text scan (varCalls) would not see it so: each argument read as Python reads it (a string, a list or
// tuple of strings, a `name=` keyword), any other argument (an f-string, an expression, a variable, `*args`) taken as
// naming it; a call that names it, or that the scan reads as naming it, other than as one plain quoted string the scan
// reads exactly (TESTS review and Codex round 1 of #6380). `text` is the parsed source (for each call's own text).
function varCallsHidden(tree: any, name: string, text: string, scanned: number): boolean {
  const lines = text.split("\n");
  const source = (x: any) => x.lineno === x.end_lineno ? byteSlice(lines[x.lineno - 1] ?? "", x.col_offset, x.end_col_offset)
    : [byteSlice(lines[x.lineno - 1] ?? "", x.col_offset), ...lines.slice(x.lineno, x.end_lineno - 1), byteSlice(lines[x.end_lineno - 1] ?? "", 0, x.end_col_offset)].join("\n");
  const strings = (a: any): string[] | null =>
    a?._type === "Constant" && typeof a.value === "string" ? [a.value]
    : (a?._type === "List" || a?._type === "Tuple") ? (a.elts.every((e: any) => e?._type === "Constant" && typeof e.value === "string") ? a.elts.map((e: any) => e.value) : null)
    : null;
  // (a function's own var: a parameter, or bound in its body and not declared global)
  const ownVar = (fn: any): boolean => {
    const a = fn.args;
    if (a && [...a.posonlyargs, ...a.args, ...a.kwonlyargs, a.vararg, a.kwarg].some((p: any) => p?.arg === "var")) return true;
    let bound = false, glob = false;
    const scan = (x: any): void => {
      if (!x || typeof x !== "object") return;
      if (Array.isArray(x)) return x.forEach(scan);
      if ((x._type === "Global" || x._type === "Nonlocal") && x.names.includes("var")) glob = true;
      if (x._type === "Name" && x.id === "var" && x.ctx?._type !== "Load") bound = true;
      if (["FunctionDef", "AsyncFunctionDef", "ClassDef"].includes(x._type) && x.name === "var") bound = true;
      if (x._type === "alias" && (x.asname ?? x.name) === "var") bound = true;
      // (a match capture and an except alias bind it too; Codex round 2 on #6380)
      if (((x._type === "MatchAs" || x._type === "MatchStar") && x.name === "var") || (x._type === "MatchMapping" && x.rest === "var")) bound = true;
      if (x._type === "ExceptHandler" && x.name === "var") bound = true;
      if (["FunctionDef", "AsyncFunctionDef", "ClassDef", "Lambda"].includes(x._type)) return;
      // (a comprehension's variables are its own: only a `:=` in it binds the function's)
      if (["ListComp", "SetComp", "DictComp", "GeneratorExp"].includes(x._type)) return walrus(x);
      for (const k of Object.keys(x)) if (k !== "_type") scan(x[k]);
    };
    const walrus = (x: any): void => {
      if (!x || typeof x !== "object") return;
      if (Array.isArray(x)) return x.forEach(walrus);
      if (x._type === "NamedExpr" && x.target?.id === "var") bound = true;
      if (["FunctionDef", "AsyncFunctionDef", "ClassDef", "Lambda"].includes(x._type)) return;
      for (const k of Object.keys(x)) if (k !== "_type") walrus(x[k]);
    };
    scan(fn._type === "Lambda" ? [fn.body] : fn.body);
    return bound && !glob;
  };
  let hidden = false, plainNaming = 0;
  const visit = (x: any): void => {
    if (hidden || !x || typeof x !== "object") return;
    if (Array.isArray(x)) return x.forEach(visit);
    if (["FunctionDef", "AsyncFunctionDef", "Lambda"].includes(x._type) && ownVar(x)) {
      // (its decorators, defaults and annotations are the enclosing scope's)
      for (const k of Object.keys(x)) if (k !== "_type" && k !== "body") visit(x[k]);
      return;
    }
    if (x._type === "Call" && x.func?._type === "Name" && x.func.id === "var") {
      const args = [...(x.args ?? []), ...(x.keywords ?? []).filter((k: any) => k.arg === "name" || k.arg == null).map((k: any) => (k.arg == null ? { _type: "Starred" } : k.value))];
      const read = args.map(strings);
      const names = read.some((r) => r === null) || read.some((r) => r!.some((v) => v.split(/[\s,]+/).includes(name)));
      // (plain: the call as written is `var('...'` with that one string, as the scan reads it: not `var(('x'))`,
      // `(var)('x')`; Codex round 2 on #6380)
      const plain = x.args?.length === 1 && read.every((r) => r !== null) && !(x.keywords ?? []).some((k: any) => k.arg === "name" || k.arg == null) && /^var\s*\(\s*(['"])[^'"\\\n]*\1\s*[,)]/.test(source(x));
      if (!plain && (names || varCalls(source(x), name).length > 0)) { hidden = true; return; }
      if (plain && names) plainNaming++;
    }
    for (const k of Object.keys(x)) if (k !== "_type") visit(x[k]);
  };
  visit(tree.body);
  // (and the plain calls naming it are the ones the scan finds: not one inside an f-string, which the scan reads as a
  // string, Codex round 2 on #6380)
  return hidden || plainNaming !== scanned;
}

// The positions of Sage code's `var('... name ...')` calls (outside strings and comments).
function varCalls(code: string, name: string): number[] {
  // (the whole cell at once: a triple-quoted string may span lines)
  const re = /(#[^\n]*)|((?:\b[rRbBuUfF]{1,2})?(?:"""(?:\\[\s\S]|(?!""")[^\\])*(?:"""|$)|'''(?:\\[\s\S]|(?!''')[^\\])*(?:'''|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?))|([\p{L}_][\p{L}\p{N}\p{Mn}\p{Mc}_]*)/gu;
  const at: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    if (m[3] !== "var" || code[m.index - 1] === ".") continue;
    const call = /^\s*\(\s*(['"])([^'"]*)\1/.exec(code.slice(m.index + 3));
    // (the string's escapes decoded, as Python reads it; a \N{...} name may be anything: counted as naming it)
    if (call && (/\\N\{/.test(call[2]) || unescapePy(call[2]).split(/[\s,]+/).includes(name))) at.push(m.index);
  }
  return at;
}

// A Python string literal's body with its \x, \u, \U and simple escapes decoded.
function unescapePy(s: string): string {
  return s.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g, (_, e: string) =>
    // (an escape past U+10FFFF is Python's syntax error: it names nothing, Codex round 1 item 2)
    e.length > 1 ? (parseInt(e.slice(1), 16) > 0x10ffff ? "\ufffd" : String.fromCodePoint(parseInt(e.slice(1), 16))) : ({ n: "\n", t: "\t", r: "\r", "0": "\0" } as Record<string, string>)[e] ?? e);
}

// Whether Sage code binds the name var itself (a def, a class, an assignment of any kind, an import), in its tree: at
// module level, or in a function that declares it global (a function's or a class's own var is not the notebook's,
// Codex round 1 item 4).
function bindsVar(code: string): boolean {
  let tree: any;
  try {
    tree = parse(preparse(code), "exec");
  } catch {
    return false;
  }
  let found = false;
  const scan = (n: any): void => {
    if (found || !n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(scan);
    if ((n._type === "Name" && n.id === "var" && n.ctx?._type !== "Load") || (["FunctionDef", "AsyncFunctionDef", "ClassDef"].includes(n._type) && n.name === "var") || (n._type === "alias" && (n.asname ?? n.name) === "var")) { found = true; return; }
    // (a body's own bindings are its own; its `global var` is found by the scan below)
    for (const k of Object.keys(n)) if (k !== "_type" && !(k === "body" && ["FunctionDef", "AsyncFunctionDef", "ClassDef", "Lambda"].includes(n._type))) scan(n[k]);
  };
  const globals = (n: any): void => {
    if (found || !n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(globals);
    if (n._type === "Global" && n.names.includes("var")) { found = true; return; }
    for (const k of Object.keys(n)) if (k !== "_type") globals(n[k]);
  };
  globals(tree.body);
  scan(tree.body);
  return found;
}

// Each `var('... name ...')` call bound as the renamed definition: the whole value (in parentheses or not, with keywords
// or not, over lines or not) of a top-level assignment whose targets are the names it makes, the renamed one as `to`
// (`xʹ2 = var('x')`, `xʹ2 = (var('x', domain='real'))`), or a whole top-level statement, which is given those targets
// (`var('x')` as `xʹ2 = var('x')`, Codex round 1 item 3); else (or a call's string has an escape, which may name it
// unseen) null.
function varCallsBound(code: string, name: string, to: string): string | null {
  // (each line start's depth, in one pass: the calls are taken last first, so the text before each is as it was;
  // not a pyDepth from the cell's start per call, which was quadratic, #5629 4)
  const depths = lineDepths(code);
  const inserts: [number, string][] = [];
  for (const i of varCalls(code, name).reverse()) {
    const start = code.lastIndexOf("\n", i - 1) + 1;
    // (a statement's start: no bracket open and no string going on there, and not after a `\` line)
    const after = code.slice(Math.max(0, start - 3), start);
    if (depths.get(start) !== 0 || /\\\r?\n$/.test(after)) return null;
    const open = code.indexOf("(", i), end = pyDepth(code, code.length, open);
    // (read in place, sticky: not a copy of the rest of the cell per call, #5629 4)
    const callRe = /\s*\(\s*(['"])([^'"\\]*)\1/y;
    callRe.lastIndex = open;
    const call = callRe.exec(code);
    if (end < 0 || !call) return null;
    const names = call[2].split(/[\s,]+/).filter(Boolean), as = names.map((v) => (v === name ? to : v));
    const lhs = /^([\p{L}_][\p{L}\p{N}\p{Mn}\p{Mc}_\u02b9]*(?:\s*,\s*[\p{L}_][\p{L}\p{N}\p{Mn}\p{Mc}_\u02b9]*)*)\s*=\s*((?:\(\s*)*)$/u.exec(code.slice(start, i));
    const closes = lhs ? (lhs[2].match(/\(/g)?.length ?? 0) : 0;
    const tail = new RegExp(`(?:[ \\t]*\\)){${closes}}[ \\t]*(?:#[^\\n]*)?(?:\\r?\\n|$)`, "y");
    tail.lastIndex = end;
    if (!tail.test(code)) return null;
    if (lhs) {
      const targets = lhs[1].split(/\s*,\s*/);
      if (targets.length !== as.length || as.some((v, k) => targets[k] !== v)) return null;
    } else if (start === i) inserts.push([i, as.join(", ") + (as.length === 1 && call[2].includes(",") ? ", = " : " = ")]); // (var('x,') gives a tuple)
    else return null;
  }
  // (the targets given, in one pass: last first above, so each position is the cell's as written)
  let out = "", at = 0;
  for (const [k, text] of inserts.reverse()) { out += code.slice(at, k) + text; at = k; }
  return out + code.slice(at);
}

// Python text's bracket depth at each line start (by its index; -1 inside a string), in one pass.
function lineDepths(code: string): Map<number, number> {
  const out = new Map<number, number>([[0, 0]]);
  let depth = 0;
  for (let j = 0; j < code.length; j++) {
    const c = code[j];
    if (c === "\n") out.set(j + 1, depth);
    else if (c === "#") {
      const e = code.indexOf("\n", j);
      if (e < 0) break;
      j = e - 1;
    } else if (c === "'" || c === '"') {
      const q = code.startsWith(c.repeat(3), j) ? c.repeat(3) : c;
      let k = j + q.length;
      while (k < code.length && !code.startsWith(q, k) && !(q.length === 1 && code[k] === "\n")) {
        if (code[k] === "\n") out.set(k + 1, -1);
        k += code[k] === "\\" ? (code[k + 1] === "\n" ? (out.set(k + 2, -1), 2) : 2) : 1;
      }
      // (a one-quote string the line ends unclosed: the newline is the next line's start, as pyDepth counts it)
      j = q.length === 1 && code[k] === "\n" ? k - 1 : k + q.length - 1;
    } else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
  }
  return out;
}

// Python text's bracket depth at `at` (-1 inside a string or a comment); or, from an open bracket at `open`, the index
// just after the bracket closing it (-1 if none before `at`).
function pyDepth(code: string, at: number, open = -1): number {
  let depth = 0;
  for (let j = open < 0 ? 0 : open; j < at; j++) {
    const c = code[j];
    if (c === "#") {
      const e = code.indexOf("\n", j);
      if (e < 0 || e >= at) return -1;
      j = e;
    } else if (c === "'" || c === '"') {
      const q = code.startsWith(c.repeat(3), j) ? c.repeat(3) : c;
      let k = j + q.length;
      while (k < code.length && !code.startsWith(q, k) && !(q.length === 1 && code[k] === "\n")) k += code[k] === "\\" ? 2 : 1;
      if (k + q.length > at) return -1;
      j = k + q.length - 1;
    } else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c) && --depth === 0 && open >= 0) return j + 1;
  }
  return open < 0 ? depth : -1;
}

// In Sage code, `var('... name ...')` calls (outside strings and comments) as
// SR.var(...), which binds without setting the global.
function srVar(code: string, name: string): string {
  // (in one pass, not a copy of the cell per call, #5629 4)
  let out = "", at = 0;
  for (const i of varCalls(code, name)) { out += code.slice(at, i) + "SR."; at = i; }
  return out + code.slice(at);
}

const STATEMENTS = new Set(["Expr", "Assign", "AugAssign", "AnnAssign", "Return", "Delete", "Raise", "Assert", "If", "While", "For",
  "AsyncFor", "With", "AsyncWith", "Try", "TryStar", "Match", "Import", "ImportFrom", "Global", "Nonlocal", "Pass", "TypeAlias"]);
const isStmt = (n: any) => STATEMENTS.has(n._type);
// (an except handler's and a match case's bodies are statements too)

// Whether a cell does what renaming `name` cannot follow (B1303), read in its tree (so not in comments, and strings
// by their values, escapes decoded, raw strings as written):
// - a string or identifier spells a new name, `xʹ2` (after NFKC: `ｘʹ2` is the same name) (5, 7, 18);
// - it reaches globals where the name is not a local (`globals()`, `vars()`, `locals()`, `eval`, `exec`, a
//   `__dict__` or `__globals__`, `__main__`, `sys.modules`) and has a string naming it (8);
// - Sage: a symbolic function's definition `f(x) = ...` binds x itself, by var (11).
// Python and Sage only: MATLAB's renamer is its own.
function renameUnsafe(code: string, name: string, mode: Mode, reached = true, taken: Set<string> = new Set()): boolean {
  if (mode !== "python" && mode !== "sage") return false;
  let tree: any;
  // (line magics masked, as the rewrite masks them: a cell with one is read too, Codex round 1 on #6380; only when the
  // cell does not parse as written: a `%` line inside a string is the string's, Codex round 2)
  const pre = (c: string) => (mode === "sage" ? preparse(c) : c);
  let parsed = pre(code);
  try {
    try {
      tree = parse(parsed, "exec");
    } catch (e) {
      const masked = maskMagics(code, null);
      if (masked === null || masked === code) throw e;
      parsed = pre(masked);
      tree = parse(parsed, "exec");
    }
  } catch {
    return false;
  }
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const spells = new RegExp(`(?<![\\p{L}\\p{N}\\p{Mn}\\p{Mc}_])${esc}\u02b9`, "u");
  const word = new RegExp(`(?<![\\p{L}\\p{N}\\p{Mn}\\p{Mc}_])${esc}(?![\\p{L}\\p{N}\\p{Mn}\\p{Mc}_\u02b9])`, "u");
  // (an identifier that spells a name the renamer may make (xʹ2): a refusal only when NFKC makes it so, its text
  // written otherwise (ｘʹ2); one written as it is (xʹ20) is among the notebook's names, `taken`, which the
  // renamer never makes, B1303 re-land)
  // (whole tokens, as the scheduler's `taken` reads them: a longer token holding the name (ax\u02b92) is not it; and the
  // names `taken` has from the other cells, which the renamer never makes either, Codex round 2, 12)
  const tokens = new Set([...code.matchAll(/[\p{L}_][\p{L}\p{N}\p{Mn}\p{Mc}_\u02b9]*/gu)].map((m) => m[0]));
  const spellsNew = (id: string): boolean => { const n = id.normalize("NFKC"); return spells.test(n) && !tokens.has(n) && !taken.has(n); };
  const REFLECT = new Set(["globals", "vars", "locals", "eval", "exec"]);
  // (spelled: anywhere; reflects and named: within one statement, its own expressions)
  let spelled = false, reflects = false, named = false, unsafe = false, callsGlobals = false, namedAnywhere = false;
  const STMTS = new Set(["body", "orelse", "finalbody", "handlers", "cases"]);
  // (whether the name is a local of a function: a parameter, or bound in its body and not declared global)
  const local = (fn: any): boolean => {
    const a = fn.args;
    if (a && [...a.posonlyargs, ...a.args, ...a.kwonlyargs, a.vararg, a.kwarg].some((x: any) => x?.arg === name)) return true;
    let bound = false, glob = false;
    const scan = (n: any): void => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(scan);
      if (n._type === "Global" || n._type === "Nonlocal") { if (n.names.includes(name)) glob = true; return; }
      if (n._type === "Name" && n.id === name && n.ctx?._type !== "Load") bound = true;
      if (["FunctionDef", "AsyncFunctionDef", "ClassDef"].includes(n._type) && n.name === name) bound = true;
      if (n._type === "alias" && (n.asname ?? n.name.split(".")[0]) === name) bound = true;
      if (["FunctionDef", "AsyncFunctionDef", "ClassDef", "Lambda"].includes(n._type)) return;
      // (a comprehension's variables are its own; only a `:=` in it binds the function's, Codex round 1 item 9)
      if (["ListComp", "SetComp", "DictComp", "GeneratorExp"].includes(n._type)) return walrus(n);
      for (const k of Object.keys(n)) if (k !== "_type") scan(n[k]);
    };
    const walrus = (n: any): void => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(walrus);
      if (n._type === "NamedExpr" && n.target?.id === name) bound = true;
      if (["FunctionDef", "AsyncFunctionDef", "ClassDef", "Lambda"].includes(n._type)) return;
      for (const k of Object.keys(n)) if (k !== "_type") walrus(n[k]);
    };
    scan(fn._type === "Lambda" ? [fn.body] : fn.body);
    return bound && !glob;
  };
  const walk = (n: any, isLocal: boolean): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach((x) => walk(x, isLocal));
    // (any name a node binds or declares: a capture, a class, an import's, an except's, a `global` list's, Codex
    // round 1 item 7)
    for (const id of [n.name, n.asname, n.rest, ...(n._type === "Global" || n._type === "Nonlocal" ? n.names : [])]) if (typeof id === "string" && spellsNew(id)) spelled = true;
    switch (n._type) {
      case "Constant":
        // (bytes too: eval and exec take them, Codex round 1 item 9)
        if (typeof n.value === "string" || n.value instanceof Uint8Array) {
          const v = (typeof n.value === "string" ? n.value : Array.from(n.value as Uint8Array, (b) => String.fromCharCode(b)).join("")).normalize("NFKC");
          if (spells.test(v)) spelled = true;
          if (word.test(v)) named = namedAnywhere = true;
        }
        return;
      case "Name":
        if (spellsNew(String(n.id))) spelled = true;
        if (!isLocal && n.id === "__main__") reflects = true;
        return;
      case "Call":
        // (a call of globals(): the module's names wherever it is, and its result may be kept: cell-wide; locals(),
        // vars(), eval and exec: the module's only where the name is no local)
        if (n.func?._type === "Name" && (n.func.id === "globals" || (REFLECT.has(n.func.id) && !isLocal))) callsGlobals = true;
        break;
      case "arg":
        if (spellsNew(String(n.arg))) spelled = true;
        break;
      case "Attribute":
        if (!isLocal && (n.attr === "__dict__" || n.attr === "__globals__" || (n.attr === "modules" && n.value?._type === "Name" && n.value.id === "sys"))) reflects = true;
        break;
      case "FunctionDef": case "AsyncFunctionDef": case "Lambda": {
        if (n.name && spellsNew(String(n.name))) spelled = true;
        for (const k of Object.keys(n)) if (k !== "_type" && k !== "body") walk(n[k], isLocal);
        walk(n._type === "Lambda" ? [n.body] : n.body, local(n));
        return;
      }
    }
    // (a statement: its own expressions as one, then the statements in it)
    if (typeof n.lineno === "number" && /^(?:[A-Z][a-zA-Z]*)$/.test(n._type) && isStmt(n)) {
      const [r0, n0] = [reflects, named];
      reflects = named = false;
      for (const k of Object.keys(n)) if (k !== "_type" && !STMTS.has(k)) walk(n[k], isLocal);
      if (reflects && named) unsafe = true;
      [reflects, named] = [r0, n0];
      for (const k of Object.keys(n)) if (STMTS.has(k)) walk(n[k], isLocal);
      return;
    }
    for (const k of Object.keys(n)) if (k !== "_type") walk(n[k], isLocal);
  };
  walk(tree.body, false);
  // (a cell above the second definition keeps the name: what it reaches by a string is the first definition's, Codex
  // round 1 item 5)
  if (spelled || (reached && (unsafe || (callsGlobals && namedAnywhere)))) return true;
  if (mode === "sage" && reached) {
    for (const m of preparse(code).matchAll(/(?:^|;)[ \t]*__tmp__\s*=\s*var\(\s*"([^"]*)"\s*\)/gm)) if (m[1].split(/[\s,]+/).includes(name)) return true;
    // (a var() call naming it in a string the text scan cannot read (r'x', '\170', '''x''', '' 'x'): its string read
    // from the tree, as Python reads it; more such calls than the scan found are calls it would leave to bind the
    // name itself, #5629 1)
    if (varCallsHidden(tree, name, parsed, varCalls(code, name).length)) return true;
  }
  return false;
}

/**
 * Page-order scoping renames a definition (`class Cʹ2`).  So that it is
 * made under its written name (its `__name__`, `__qualname__`, code names,
 * what decorators and metaclasses see), each top-level def or class (also in
 * if, for, with, try blocks) whose name `scoped` maps to a name as written is
 * made under that name, between `__sb_push__(globals(), "C")`, which keeps
 * the previous C, and `__sb_pop__(globals(), "C", "Cʹ2")`, which moves the new
 * one to Cʹ2 and puts the previous C back.  And f-strings' `{x=}` text and
 * t-strings' expressions show the names as written.  In place, in pyparse's
 * tree, at the definition's positions (no line moves).  The interpreter
 * defines the two functions in its builtins (RENAME_HELPER).
 */
export function restoreDefNames(tree: any, scoped: Record<string, string>): void {
  const keys = Object.keys(scoped);
  if (!keys.length) return;
  const re = new RegExp(`(?<![\\p{L}\\p{N}_\u02b9])(${keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}\\p{N}\\p{Mn}\\p{Mc}_\u02b9])`, "gu");
  const written = (t: string) => t.replace(re, (k) => scoped[k]);
  // (an f-string's text joins a `{x=}` label to the text before it, `f"value{xʹ2=}"` being "valuexʹ2=": the label is
  // the text's end that lies inside the next field, by their positions (bytes, on one line), and is written on its own;
  // the text before it as written, `f"ampʹ2"` kept, #5499 reviews)
  const texts1 = (v: any, f: any): string => {
    const bytes = f && f.lineno === v.end_lineno ? v.end_col_offset - f.col_offset - 1 : -1;
    if (bytes <= 0) return written(v.value);
    const chars = [...(v.value as string)];
    let b = 0, k = v.value.length;
    for (let j = chars.length - 1; j >= 0 && b < bytes; j--) { b += bytesLen(chars[j]); k -= chars[j].length; }
    return b === bytes ? written(v.value.slice(0, k)) + written(v.value.slice(k)) : written(v.value);
  };
  // (source text Python keeps: f"{x=}"'s label, a t-string's expression)
  const texts = (n: any): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(texts);
    if ((n._type === "JoinedStr" || n._type === "TemplateStr") && Array.isArray(n.values)) n.values.forEach((v: any, i: number) => { if (v?._type === "Constant" && typeof v.value === "string") v.value = texts1(v, n.values[i + 1]); });
    if (n._type === "Interpolation" && typeof n.str === "string") n.str = written(n.str);
    for (const k of Object.keys(n)) if (k !== "_type") texts(n[k]);
  };
  texts(tree.body);
  // (`globals`: in a function, the `global` statements naming the module's
  // names, or null at the top level; a definition there of an internal name
  // the function declares global is lowered too, with the written name
  // declared global as well)
  const fix = (list: any[], globals: any[] | null): any[] => {
    const out: any[] = [];
    for (const st of list) {
      const isDef = st._type === "FunctionDef" || st._type === "AsyncFunctionDef" || st._type === "ClassDef";
      if (!isDef) {
        for (const key of ["body", "orelse", "finalbody"]) if (Array.isArray(st[key])) st[key] = fix(st[key], globals);
        if (Array.isArray(st.handlers)) for (const h of st.handlers) h.body = fix(h.body, globals);
        if (Array.isArray(st.cases)) for (const c of st.cases) c.body = fix(c.body, globals);
      } else {
        // (a function's or class's body: its `global` statements)
        const gs: any[] = [];
        const scan = (n: any): void => {
          if (!n || typeof n !== "object") return;
          if (Array.isArray(n)) return n.forEach(scan);
          if (n._type === "Global") gs.push(n);
          if (n._type === "FunctionDef" || n._type === "AsyncFunctionDef" || n._type === "ClassDef" || n._type === "Lambda") return;
          for (const k of Object.keys(n)) if (k !== "_type") scan(n[k]);
        };
        scan(st.body);
        st.body = fix(st.body, gs);
      }
      const declared = globals === null || globals.some((g) => g.names.includes(st.name));
      const w = isDef && declared && Object.hasOwn(scoped, st.name) ? scoped[st.name] : null;
      if (w === null) {
        out.push(st);
        continue;
      }
      const at = (n: any) => ({ lineno: n.lineno, col_offset: n.col_offset, end_lineno: n.lineno, end_col_offset: n.col_offset });
      const call = (fn: string, args: string[], pos: any) => {
        const nm = (id: string) => ({ _type: "Name", id, ctx: { _type: "Load" }, ...pos });
        // ((lambda: 0).__globals__: the module's globals, whatever names the
        // code binds, `globals` included)
        const noArgs = { _type: "arguments", posonlyargs: [], args: [], vararg: null, kwonlyargs: [], kw_defaults: [], kwarg: null, defaults: [] };
        const g = { _type: "Attribute", value: { _type: "Lambda", args: noArgs, body: { _type: "Constant", value: 0, kind: null, ...pos }, ...pos }, attr: "__globals__", ctx: { _type: "Load" }, ...pos };
        return { _type: "Expr", value: { _type: "Call", func: nm(fn), args: [g, ...args.map((v) => ({ _type: "Constant", value: v, kind: null, ...pos }))], keywords: [], ...pos }, ...pos };
      };
      const internal = st.name;
      st.name = w;
      if (globals) for (const g of globals) if (g.names.includes(internal) && !g.names.includes(w)) g.names.push(w);
      out.push(call("__sb_push__", [w], at(st)), st, call("__sb_pop__", [w, internal], { lineno: st.end_lineno, col_offset: st.end_col_offset, end_lineno: st.end_lineno, end_col_offset: st.end_col_offset }));
    }
    return out;
  };
  tree.body = fix(tree.body, null);
}

/** Python defining `__sb_push__` and `__sb_pop__` in the builtins (restoreDefNames). */
export const RENAME_HELPER = `import builtins as _b
def _sb_lowering():
    missing = object()
    saved = []
    def push(g, w):
        saved.append((w, g.get(w, missing)))
    def pop(g, w, n):
        g[n] = g[w]
        while saved:
            sw, v = saved.pop()
            if sw == w:
                break
        else:
            return
        if v is missing:
            g.pop(w, None)
        else:
            g[w] = v
    return push, pop
_b.__sb_push__, _b.__sb_pop__ = _sb_lowering()
del _b, _sb_lowering
`;
