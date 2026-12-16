// What a cell may do to package state, read from its code (the notebook's
// module-state setters, PR #15107 rounds 8-10). Never from whether a value
// changed: an in-place mutation, or an assignment of the value already there,
// changes nothing visible, yet a fresh run depends on it.
//
// The code gives effects on chains (a name, attributes, subscripts), aliases
// followed in every scope (`s = store`, `d = store.settings["shop"]`, an import
// inside a function, a loop over a package's list, a shallow copy):
// - mut: an object is certainly changed: an attribute or subscript of it
//   assigned, augmented-assigned or deleted, setattr/delattr, a mutating method
//   (append, update, pop, ...), `x += ...` on a name;
// - esc: an object is handed to code the analysis can't see (a call it can't
//   resolve): it may be changed;
// - call: a call the worker resolves after the run (a package's function, a
//   function another cell defined, a method of an object), its arguments as
//   chains: the callee's own effects are read from its source and applied, the
//   arguments bound to its parameters;
// - all: anything may change (global, exec, eval, globals(), vars(), code that
//   doesn't parse).
// Reads are no effects: subscripts, getattr, .get/.keys/.values/.items/.copy and
// other read-only methods, class attributes, f-strings, pure builtins.
// A function or lambda the cell defines is summarized (its effects on its own
// parameters and on globals, what it returns), and a call of it applies the
// summary to its arguments; so is a method of a class the cell defines.
//
// The worker (web/worker.ts) follows each chain after the run without running
// Python, and makes the cell a DEFINITE SETTER of a package (mut reaching the
// package or a mutable object reachable from it), UNSURE about it (esc or an
// unresolved call reaching such an object), or neither (a reader).
//
// A copy keeps its elements: `list(x)`, `dict(x)`, `copy.copy(x)`, `x[a:b]`,
// `x.copy()`, `x.values()`, a comprehension over x, a display `(a, b)` are
// containers whose elements are x's (the step `elems`: indexing such a container
// gives the value before it). `copy.deepcopy(x)` is a new value.
import { parse } from "../pyparse/src/index";
import { preparse } from "./sagepre";

export type Step = { a: string } | { k: string | number } | { any: true } | { elems: true };
// a global of the notebook (or, in a package's function, of its module); a module by its full name; a parameter
export type Root = { g: string } | { m: string } | { p: string };
export interface Chain { root: Root; path: Step[] }
// what a value may be: its chains, or null (a new value holding nothing of a package's)
export type Val = Chain[] | null;
export type Effect =
  | { k: "mut"; c: Chain }
  | { k: "esc"; c: Chain }
  // f: the callee's chains (m: a method of the objects f is), or null (computed); ret: a mutation of its result
  | { k: "call"; f: Chain[] | null; m?: string; args: Val[]; kw: [string, Val][]; ret?: Step[] }
  | { k: "all" };
export interface Summary {
  params: string[];
  // (a parameter's default, when a call doesn't give it)
  defaults: [string, Val][];
  // it may have side effects outside memory (I/O), or does something the analysis can't see into
  impure: boolean;
  vararg: string | null;
  kwarg: string | null;
  effects: Effect[];
  returns: Chain[];
}
export interface Analysis {
  effects: Effect[];
  /** the cell's top-level functions ("f") and its classes' methods ("C.m") */
  fns: [string, Summary][];
  /** the cell may have side effects outside memory (I/O), or does something the analysis can't see into (the worker
   * adds the calls it resolves after the run) */
  impure: boolean;
}

// Builtins that never change their arguments.
export const PURE = new Set(["print", "len", "repr", "str", "int", "float", "bool", "complex", "format", "isinstance", "issubclass", "type",
  "id", "hash", "abs", "round", "min", "max", "sum", "sorted", "list", "tuple", "set", "frozenset", "dict", "range", "enumerate",
  "zip", "any", "all", "hasattr", "getattr", "ascii", "bin", "hex", "oct", "chr", "ord", "divmod", "pow", "open", "reversed",
  "iter", "next", "filter", "map", "callable", "bytes", "bytearray"]);
const OPAQUE = new Set(["exec", "eval", "globals", "vars", "locals", "__import__", "compile"]);
// (copies of their first argument: containers holding its elements)
const COPIES = new Set(["list", "tuple", "set", "frozenset", "sorted", "dict", "reversed", "iter", "filter"]);
const PAIRS = new Set(["enumerate", "zip"]);
// Methods that only read (no effect), and those that change their object.
export const READS = new Set(["get", "keys", "values", "items", "copy", "count", "index", "__getitem__", "__contains__", "__len__",
  "startswith", "endswith", "upper", "lower", "strip", "lstrip", "rstrip", "split", "rsplit", "join", "format", "format_map",
  "replace", "find", "rfind", "title", "capitalize", "casefold", "encode", "decode", "isdigit", "isalpha", "isalnum",
  "isspace", "isupper", "islower", "isnumeric", "isdecimal", "isidentifier", "splitlines", "zfill", "center", "ljust", "rjust",
  "partition", "rpartition", "removeprefix", "removesuffix", "expandtabs", "translate", "__str__", "__repr__", "__format__",
  "conjugate", "bit_length", "is_integer", "as_integer_ratio", "hex", "issubset", "issuperset", "isdisjoint", "union",
  "intersection", "difference", "symmetric_difference", "most_common", "tolist"]);
export const MUTATES = new Set(["append", "extend", "insert", "remove", "pop", "clear", "update", "setdefault", "add", "discard",
  "sort", "reverse", "popitem", "__setitem__", "__delitem__", "__iadd__", "__ior__", "difference_update", "intersection_update",
  "symmetric_difference_update", "appendleft", "extendleft", "popleft", "rotate", "fill", "resize", "put", "subtract"]);

export function moduleEffects(code: string, opts: { sage?: boolean } = {}): Analysis {
  let tree: any;
  try {
    tree = parse(opts.sage ? preparse(code) : code, "exec", opts.sage ? { sage: true } : {});
  } catch {
    return { effects: [{ k: "all" }], fns: [], impure: true };
  }
  return analyze(tree.body ?? []);
}

/** A package function's summary, from its module's source; null if it isn't a plain function there. */
export function functionSummary(source: string, qualname: string): Summary | null {
  let tree: any;
  try {
    tree = parse(source, "exec");
  } catch {
    return null;
  }
  const [first, second, ...more] = qualname.split(".");
  if (more.length) return null;
  let body = tree.body;
  let node: any = null;
  if (second !== undefined) {
    const cls = body.find((n: any) => n._type === "ClassDef" && n.name === first);
    if (!cls) return null;
    body = cls.body;
  }
  const name = second ?? first;
  for (const n of body) if ((n._type === "FunctionDef" || n._type === "AsyncFunctionDef") && n.name === name) node = n;
  if (!node) return null;
  const a = analyze([node]);
  return a.fns.find(([n]) => n === name)?.[1] ?? null;
}

interface Scope {
  // a name's possible values (an alias, or several); a local bound to anything else has []
  names: Map<string, Chain[]>;
  locals: Set<string>;
  fns: Map<string, Summary>;
  parent: Scope | null;
  // (in a function: what it returns)
  returns: Chain[] | null;
}

// The names a function body binds (its locals), not looking into nested functions and classes.
function bound(body: any, into: Set<string>) {
  const target = (t: any) => {
    if (!t) return;
    if (t._type === "Name") into.add(t.id);
    else if (t._type === "Tuple" || t._type === "List") for (const x of t.elts) target(x);
    else if (t._type === "Starred") target(t.value);
  };
  const walk = (n: any): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { for (const x of n) walk(x); return; }
    switch (n._type) {
      case "FunctionDef": case "AsyncFunctionDef": case "ClassDef": into.add(n.name); return;
      case "Lambda": return;
      case "Assign": for (const t of n.targets) target(t); break;
      case "AugAssign": case "AnnAssign": case "For": case "AsyncFor": target(n.target); break;
      case "With": case "AsyncWith": for (const it of n.items) target(it.optional_vars); break;
      case "NamedExpr": target(n.target); break;
      case "ExceptHandler": if (n.name) into.add(n.name); break;
      case "Import": case "ImportFrom":
        for (const a of n.names) into.add((a.asname ?? a.name).split(".")[0]);
        break;
    }
    for (const k of Object.keys(n)) if (k !== "_type" && typeof n[k] === "object") walk(n[k]);
  };
  walk(body);
}

// (a subscript's constant key: a str, or an int (the parser's are bigints), negative too)
function constKey(n: any): string | number | null {
  if (n?._type === "Constant") return typeof n.value === "string" ? n.value : typeof n.value === "bigint" || typeof n.value === "number" ? Number(n.value) : null;
  if (n?._type === "UnaryOp" && n.op?._type === "USub") { const k = constKey(n.operand); return typeof k === "number" ? -k : null; }
  return null;
}
const extend = (cs: Chain[], ...steps: Step[]): Chain[] => cs.map((c) => ({ root: c.root, path: [...c.path, ...steps] }));
const ANY: Step = { any: true }, ELEMS: Step = { elems: true };

// Bind a summary's parameters to a call's values, and its effects and returns to them.
export function apply(s: Summary, args: Val[], kw: [string, Val][], star: boolean): { effects: Effect[]; returns: Chain[] } {
  const env = new Map<string, Val>();
  const join = (a: Val, b: Val): Val => (a === null ? b : b === null ? a : [...a, ...b]);
  if (star) {
    // (a *args or **kwargs call: any argument may be any parameter)
    let all: Val = null;
    for (const v of [...args, ...kw.map(([, v]) => v)]) all = join(all, v);
    for (const p of s.params) env.set(p, all);
    for (const p of [s.vararg, s.kwarg]) if (p) env.set(p, all && extend(all, ELEMS));
  } else {
    args.forEach((v, i) => {
      if (i < s.params.length) env.set(s.params[i], join(env.get(s.params[i]) ?? null, v));
      else if (s.vararg && v) env.set(s.vararg, join(env.get(s.vararg) ?? null, extend(v, ELEMS)));
    });
    for (const [name, v] of kw) {
      if (s.params.includes(name)) env.set(name, join(env.get(name) ?? null, v));
      else if (s.kwarg && v) env.set(s.kwarg, join(env.get(s.kwarg) ?? null, extend(v, ELEMS)));
    }
  }
  for (const [p, v] of s.defaults) if (!env.has(p)) env.set(p, v);
  const sub = (c: Chain): Chain[] => {
    if (!("p" in c.root)) return [c];
    const v = env.get(c.root.p);
    return v ? extend(v, ...c.path) : [];
  };
  const subVal = (v: Val): Val => (v === null ? null : v.flatMap(sub));
  const effects: Effect[] = [];
  for (const e of s.effects) {
    if (e.k === "mut" || e.k === "esc") for (const c of sub(e.c)) effects.push({ k: e.k, c });
    else if (e.k === "call") effects.push({ ...e, f: subVal(e.f), args: e.args.map(subVal), kw: e.kw.map(([n, v]) => [n, subVal(v)]) });
    else effects.push(e);
  }
  return { effects, returns: s.returns.flatMap(sub) };
}

function analyze(body: any[]): Analysis {
  const top: Scope = { names: new Map(), locals: new Set(), fns: new Map(), parent: null, returns: null };
  const topFns: [string, Summary][] = [];
  let fx: Effect[] = [];
  let impure = false;

  const resolve = (name: string, scope: Scope): Chain[] => {
    for (let s: Scope | null = scope; s; s = s.parent) {
      const known = s.names.get(name);
      // (a global is also whatever it is at the run's end: another cell may have bound it)
      if (s.parent === null) return [...(known ?? []), { root: { g: name }, path: [] }];
      if (known) return known;
      if (s.locals.has(name)) return [];
    }
    return [{ root: { g: name }, path: [] }];
  };
  const fnOf = (name: string, scope: Scope): Summary | null => {
    for (let s: Scope | null = scope; s; s = s.parent) {
      const f = s.fns.get(name);
      if (f) return f;
      if (s.locals.has(name) || s.names.has(name)) return null;
    }
    return null;
  };
  const isBuiltin = (name: string, scope: Scope) => {
    const rs = resolve(name, scope);
    return rs.length === 1 && "g" in rs[0].root && !top.names.get(name)?.length && !fnOf(name, scope);
  };
  // (the callee `copy.copy` / `copy.deepcopy` of the standard library's copy)
  const copyFn = (f: any, scope: Scope): string | null =>
    f?._type === "Attribute" && f.value?._type === "Name" && f.value.id === "copy" && isBuiltinModule("copy", scope) && (f.attr === "copy" || f.attr === "deepcopy") ? f.attr : null;
  const isBuiltinModule = (name: string, scope: Scope) => {
    const rs = resolve(name, scope);
    return rs.some((c) => ("g" in c.root && c.root.g === name) || ("m" in c.root && c.root.m === name));
  };

  // what an expression may be (its chains), or null: a new value holding nothing of a package's
  const valueOf = (e: any, scope: Scope): Val => {
    if (!e) return null;
    switch (e._type) {
      case "Name": return resolve(e.id, scope);
      case "Starred": case "NamedExpr": case "Await": return valueOf(e.value, scope);
      case "Attribute": {
        const base = valueOf(e.value, scope);
        return base && extend(base, { a: e.attr });
      }
      case "Subscript": {
        const base = valueOf(e.value, scope);
        if (!base) return null;
        const s = e.slice;
        if (s?._type === "Slice") return extend(base, ANY, ELEMS);
        const k = constKey(s);
        return extend(base, k === null ? ANY : { k });
      }
      case "IfExp": return join(valueOf(e.body, scope), valueOf(e.orelse, scope));
      case "BoolOp": return e.values.reduce((acc: Val, v: any) => join(acc, valueOf(v, scope)), null);
      case "List": case "Tuple": case "Set": {
        let out: Val = null;
        for (const x of e.elts) {
          const v = x._type === "Starred" ? valueOf(x.value, scope) && extend(valueOf(x.value, scope)!, ANY) : valueOf(x, scope);
          if (v) out = join(out, extend(v, ELEMS));
        }
        return out;
      }
      case "Dict": {
        let out: Val = null;
        for (const x of e.values) { const v = valueOf(x, scope); if (v) out = join(out, extend(v, ELEMS)); }
        return out;
      }
      case "ListComp": case "SetComp": case "GeneratorExp": case "DictComp": {
        const inner: Scope = { names: new Map(), locals: new Set(), fns: new Map(), parent: scope, returns: null };
        for (const g of e.generators) {
          walk(g.iter, inner);
          assign(g.target, elementOf(g.iter, inner), inner);
          walk(g.ifs, inner);
        }
        const v = e._type === "DictComp" ? valueOf(e.value, inner) : valueOf(e.elt, inner);
        walk(e._type === "DictComp" ? [e.key, e.value] : e.elt, inner);
        return v && extend(v, ELEMS);
      }
      case "Call": return callValue(e, scope);
    }
    return null;
  };
  const join = (a: Val, b: Val): Val => (a === null ? b : b === null ? a : [...a, ...b]);
  const elementOf = (iter: any, scope: Scope): Val => {
    const v = valueOf(iter, scope);
    return v && extend(v, ANY);
  };
  // every chain an expression reads (a receiver or target the code can't follow)
  const chainsIn = (e: any, scope: Scope): Chain[] => {
    const out: Chain[] = [];
    const visit = (n: any) => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) { for (const x of n) visit(x); return; }
      if (n._type === "Name" || n._type === "Attribute" || n._type === "Subscript") {
        const c = valueOf(n, scope);
        if (c) { out.push(...c); return; }
      }
      if (n._type === "Lambda") return;
      for (const k of Object.keys(n)) if (k !== "_type" && typeof n[k] === "object") visit(n[k]);
    };
    visit(e);
    return out;
  };
  // an object changed: a chain, or (a call's result) the call, its result's path changed
  const mutateOf = (e: any, scope: Scope, path: Step[] = []): void => {
    if (e?._type === "Call") { callValue(e, scope, path); return; }
    if (e?._type === "Attribute") { mutateOf(e.value, scope, [{ a: e.attr }, ...path]); return; }
    if (e?._type === "Subscript" && !valueOf(e.value, scope)) { mutateOf(e.value, scope, [ANY, ...path]); return; }
    const v = valueOf(e, scope);
    if (v) for (const c of extend(v, ...path)) fx.push({ k: "mut", c });
    else for (const c of chainsIn(e, scope)) fx.push({ k: "esc", c });
  };
  const argsOf = (c: any, scope: Scope) => {
    let star = false;
    const args: Val[] = (c.args ?? []).map((a: any) => {
      if (a._type === "Starred") { star = true; return valueOf(a.value, scope) && extend(valueOf(a.value, scope)!, ANY); }
      return valueOf(a, scope);
    });
    const kw: [string, Val][] = (c.keywords ?? []).map((k: any) => {
      if (k.arg === null || k.arg === undefined) star = true;
      return [k.arg ?? "**", valueOf(k.value, scope)];
    });
    return { args, kw, star };
  };
  const escape = (vals: Val[]) => { for (const v of vals) for (const c of v ?? []) fx.push({ k: "esc", c }); };

  // A call: its effects, and what it returns (a chain, or null). ret: a mutation of its result at this path.
  const callValue = (c: any, scope: Scope, ret?: Step[]): Val => {
    const f = c.func;
    const { args, kw, star } = argsOf(c, scope);
    const all = [...args, ...kw.map(([, v]) => v)];
    const mutRet = (v: Val) => { if (ret && v) for (const x of extend(v, ...ret)) fx.push({ k: "mut", c: x }); };
    if (f?._type === "Name") {
      const own = fnOf(f.id, scope);
      if (own) {
        // (a function this cell defines: its summary, applied to these arguments)
        const r = apply(own, args, kw, star);
        if (own.impure) impure = true;
        fx.push(...r.effects);
        mutRet(r.returns);
        return r.returns.length ? r.returns : null;
      }
      if (isBuiltin(f.id, scope)) {
        if (OPAQUE.has(f.id)) { fx.push({ k: "all" }); return null; }
        if (f.id === "setattr" || f.id === "delattr") {
          const v = args[0];
          if (v) for (const x of v) fx.push({ k: "mut", c: x });
          else if (c.args?.[0]) for (const x of chainsIn(c.args[0], scope)) fx.push({ k: "esc", c: x });
          return null;
        }
        if (f.id === "getattr" && args[0]) {
          const name = c.args?.[1];
          const v = extend(args[0], name?._type === "Constant" && typeof name.value === "string" ? { a: name.value } : ANY);
          mutRet(v);
          return args.length > 2 ? join(v, args[2]) : v;
        }
        if (COPIES.has(f.id)) { const v = args[0] && extend(args[0], ANY, ELEMS); mutRet(v); return v; }
        if (PAIRS.has(f.id)) {
          let v: Val = null;
          for (const a of args) if (a) v = join(v, extend(a, ANY, ELEMS, ELEMS));
          return v;
        }
        if (f.id === "next" && args[0]) return extend(args[0], ANY);
        // (I/O, or code run that the analysis doesn't follow: map's and filter's function, a key function)
        if (f.id === "open" || f.id === "map" || f.id === "filter" || kw.some(([n]) => n === "key" || n === "file")) impure = true;
        if (f.id === "map") { escape(args); return null; }
        if (PURE.has(f.id)) return null;
      }
    }
    const cp = copyFn(f, scope);
    if (cp) {
      if (cp === "deepcopy" || !args[0]) return null;
      const v = extend(args[0], ANY, ELEMS);
      mutRet(v);
      return v;
    }
    if (f?._type === "Attribute") {
      const recv = valueOf(f.value, scope);
      if (READS.has(f.attr) && recv) {
        // (a read: what it gives is part of its object)
        if (f.attr === "get" || f.attr === "__getitem__") {
          const k = c.args?.[0];
          const key = constKey(k);
          const v = join(extend(recv, key === null ? ANY : { k: key }), args[1] ?? null);
          mutRet(v);
          return v;
        }
        if (f.attr === "copy" || f.attr === "values") { const v = extend(recv, ANY, ELEMS); mutRet(v); return v; }
        if (f.attr === "items") return extend(recv, ANY, ELEMS, ELEMS);
        return null;
      }
      if (MUTATES.has(f.attr) && recv) {
        for (const x of recv) fx.push({ k: "mut", c: x });
        if (f.attr === "pop" || f.attr === "setdefault" || f.attr === "popitem" || f.attr === "popleft") {
          const v = extend(recv, ANY);
          mutRet(v);
          return v;
        }
        return null;
      }
      if (!recv) {
        // (a method of a new object: a read of it is nothing; a change of it, or a method the analysis doesn't know,
        // changes what it is, which may be a package's (the result of an accessor): a change at that path)
        const known = READS.has(f.attr) || MUTATES.has(f.attr);
        if (!known) impure = true;
        if (f.value?._type === "Call") callValue(f.value, scope, READS.has(f.attr) ? undefined : []);
        else {
          walk(f.value, scope);
          if (!READS.has(f.attr)) for (const x of chainsIn(f.value, scope)) fx.push({ k: known ? "mut" : "esc", c: x });
        }
        if (!READS.has(f.attr)) escape(all);
        return null;
      }
      fx.push({ k: "call", f: recv, m: f.attr, args, kw, ...(ret ? { ret } : {}) });
      return null;
    }
    fx.push({ k: "call", f: valueOf(f, scope), args, kw, ...(ret ? { ret } : {}) });
    if (star) escape(all);
    return null;
  };

  const assign = (t: any, value: Val, scope: Scope) => {
    if (!t) return;
    if (t._type === "Name") {
      // (added to, never replaced: the code may take either branch)
      scope.names.set(t.id, [...(scope.names.get(t.id) ?? []), ...(value ?? [])]);
    } else if (t._type === "Tuple" || t._type === "List") {
      for (const x of t.elts) assign(x, value && extend(value, ANY), scope);
    } else if (t._type === "Starred") assign(t.value, value && extend(value, ANY, ELEMS), scope);
    else if (t._type === "Attribute" || t._type === "Subscript") mutateOf(t.value, scope);
  };
  const assignNode = (t: any, valueNode: any, scope: Scope) => {
    // (a display unpacked pairwise)
    if ((t._type === "Tuple" || t._type === "List") && valueNode && (valueNode._type === "Tuple" || valueNode._type === "List") && valueNode.elts.length === t.elts.length && !t.elts.some((x: any) => x._type === "Starred")) {
      t.elts.forEach((x: any, i: number) => assignNode(x, valueNode.elts[i], scope));
      return;
    }
    assign(t, valueOf(valueNode, scope), scope);
  };

  // (defaults are evaluated where the function is defined: the last positional parameters', the keyword-only ones')
  const defaultsOf = (args: any, scope: Scope): [string, Val][] => {
    if (!args) return [];
    const out: [string, Val][] = [];
    const positional = [...(args.posonlyargs ?? []), ...(args.args ?? [])];
    const d = args.defaults ?? [];
    d.forEach((e: any, i: number) => { const p = positional[positional.length - d.length + i]; if (p) out.push([p.arg, valueOf(e, scope)]); });
    (args.kwonlyargs ?? []).forEach((a: any, i: number) => { const e = args.kw_defaults?.[i]; if (e) out.push([a.arg, valueOf(e, scope)]); });
    return out;
  };
  const summarize = (node: any, scope: Scope): Summary => {
    const inner: Scope = { names: new Map(), locals: new Set(), fns: new Map(), parent: scope, returns: [] };
    const args = node.args;
    const params: string[] = [];
    for (const a of [...(args?.posonlyargs ?? []), ...(args?.args ?? []), ...(args?.kwonlyargs ?? [])]) params.push(a.arg);
    const vararg = args?.vararg?.arg ?? null, kwarg = args?.kwarg?.arg ?? null;
    for (const p of [...params, vararg, kwarg]) if (p) { inner.locals.add(p); inner.names.set(p, [{ root: { p }, path: [] }]); }
    bound(node.body, inner.locals);
    const outer = fx, outerImpure = impure;
    fx = [];
    impure = false;
    walk(node.body, inner);
    const effects = fx, own = impure;
    fx = outer;
    impure = outerImpure;
    return { params, vararg, kwarg, defaults: defaultsOf(node.args, scope), impure: own, effects, returns: inner.returns ?? [] };
  };

  const walk = (n: any, scope: Scope): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { for (const x of n) walk(x, scope); return; }
    switch (n._type) {
      case "Global": fx.push({ k: "all" }); return;
      case "FunctionDef": case "AsyncFunctionDef": {
        walk([n.decorator_list, n.args?.defaults, n.args?.kw_defaults], scope);
        const s = summarize(n, scope);
        scope.names.set(n.name, scope.names.get(n.name) ?? []);
        // (a decorated function is whatever its decorator returns: no summary; its calls are unresolved)
        if (n.decorator_list?.length) { impure = true; return; }
        scope.fns.set(n.name, s);
        if (scope === top) topFns.push([n.name, s]);
        return;
      }
      case "Lambda":
        walk([n.args?.defaults, n.args?.kw_defaults], scope);
        summarize({ args: n.args, body: [{ _type: "Return", value: n.body }] }, scope);
        return;
      case "ClassDef": {
        walk([n.decorator_list, n.bases, n.keywords], scope);
        if (n.decorator_list?.length || n.keywords?.length) impure = true;
        const inner: Scope = { names: new Map(), locals: new Set(), fns: new Map(), parent: scope, returns: null };
        bound(n.body, inner.locals);
        for (const m of n.body) {
          if ((m._type === "FunctionDef" || m._type === "AsyncFunctionDef")) {
            walk([m.decorator_list, m.args?.defaults, m.args?.kw_defaults], inner);
            // (methods see the enclosing scope, not the class body's names)
            const s = summarize(m, scope);
            if (m.decorator_list?.length) impure = true;
            else if (scope === top) topFns.push([`${n.name}.${m.name}`, s]);
          } else walk(m, inner);
        }
        return;
      }
      case "Return":
        if (n.value) {
          walk(n.value, scope);
          const v = valueOf(n.value, scope);
          for (let s: Scope | null = scope; s; s = s.parent) if (s.returns) { s.returns.push(...(v ?? [])); break; }
        }
        return;
      case "Assign":
        walk(n.value, scope);
        for (const t of n.targets) { assignNode(t, n.value, scope); walkTarget(t, scope); }
        return;
      case "AnnAssign":
        if (n.value) { walk(n.value, scope); assignNode(n.target, n.value, scope); walkTarget(n.target, scope); }
        return;
      case "AugAssign":
        walk(n.value, scope);
        mutateOf(n.target._type === "Name" ? n.target : n.target.value, scope);
        walkTarget(n.target, scope);
        return;
      case "Delete":
        for (const t of n.targets) if (t._type === "Attribute" || t._type === "Subscript") { mutateOf(t.value, scope); walkTarget(t, scope); }
        return;
      case "NamedExpr": walk(n.value, scope); assign(n.target, valueOf(n.value, scope), scope); return;
      case "For": case "AsyncFor":
        walk(n.iter, scope);
        assign(n.target, elementOf(n.iter, scope), scope);
        walk([n.body, n.orelse], scope);
        return;
      case "ListComp": case "SetComp": case "GeneratorExp": case "DictComp":
        valueOf(n, scope);
        return;
      case "With": case "AsyncWith":
        // (a context manager's own code runs: not followed)
        impure = true;
        for (const it of n.items) { walk(it.context_expr, scope); assign(it.optional_vars, null, scope); }
        walk(n.body, scope);
        return;
      case "Import":
        // (inside a function: a local alias of the module; at the top a global, read as it is at the end)
        if (scope.parent) for (const a of n.names) {
          const name = a.asname ?? a.name.split(".")[0];
          scope.names.set(name, [...(scope.names.get(name) ?? []), { root: { m: a.asname ? a.name : a.name.split(".")[0] }, path: [] }]);
        }
        return;
      case "ImportFrom":
        if (scope.parent) for (const a of n.names) {
          if (a.name === "*") { fx.push({ k: "all" }); continue; }
          if (!n.module || n.level) continue;
          const name = a.asname ?? a.name;
          scope.names.set(name, [...(scope.names.get(name) ?? []), { root: { m: n.module }, path: [{ a: a.name }] }]);
        }
        return;
      case "Call":
        callValue(n, scope);
        // (the arguments' own calls; the callee's)
        walk([n.func?._type === "Attribute" ? n.func.value : n.func?._type === "Name" ? null : n.func, n.args, n.keywords], scope);
        return;
    }
    for (const k of Object.keys(n)) if (k !== "_type" && typeof n[k] === "object") walk(n[k], scope);
  };
  // (the calls inside an assignment target: `x[f()] = 1`)
  const walkTarget = (t: any, scope: Scope) => {
    if (t?._type === "Attribute") walk(t.value?._type === "Call" ? t.value.args : t.value, scope);
    else if (t?._type === "Subscript") { walk(t.slice, scope); walk(t.value?._type === "Call" ? t.value.args : t.value, scope); }
    else if (t?._type === "Tuple" || t?._type === "List") for (const x of t.elts) walkTarget(x, scope);
  };
  walk(body, top);
  return { effects: fx, fns: topFns, impure };
}
