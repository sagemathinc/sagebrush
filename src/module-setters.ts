// What a cell may change package state through, read from its code alone (the
// notebook's module-state setters, PR #15107 rounds 8 and 9). Never from whether
// a value changed: an in-place mutation, or an assignment of the value already
// there, changes nothing visible, yet a fresh run depends on it.
//
// The code gives three kinds of effects, each as a chain of a name, attributes and
// subscripts, aliases followed (`s = store`, `d = store.settings["shop"]`,
// `import store` inside a function, a loop over a package's list):
// - mutate: an object whose state is changed: the object of an attribute or
//   subscript assigned, augmented-assigned or deleted at any depth, a name
//   augmented-assigned (`x += [1]` changes a list in place), setattr/delattr's
//   first argument;
// - call: a method's receiver (`p.settings.update()`, `p.f()`) or a called name;
// - pass: a value passed to a call that is not a known pure builtin (the callee
//   could change it).
// The bodies of every function, lambda and class the cell defines are read too,
// called or not (the conservative call graph). `global`, exec, eval, globals(),
// vars(), a star import inside a function, or code that doesn't parse make it `all`.
//
// The worker (web/worker.ts) decides each effect after the run by the value its
// chain leads to: it counts only for a workspace module or a mutable object
// reachable from one. A str, int, float, bytes, frozenset or tuple of immutables
// never counts, wherever it is passed; a method of an object that isn't the
// package's (`f.write(...)`) never counts by itself. When a chain can't be
// followed to its end, the last value reached decides, conservatively.
import { parse } from "../pyparse/src/index";
import { preparse } from "./sagepre";

export type Step = { a: string } | { k: string | number } | { any: true };
// a global name of the notebook, or a module imported (by its full name) inside a function
export type Root = { g: string } | { m: string };
export interface Chain { root: Root; path: Step[] }
export interface Effects {
  mutate: Chain[];
  call: Chain[];
  pass: Chain[];
  /** the cell may change anything */
  all: boolean;
}

// Builtins that never change their arguments.
const PURE = new Set(["print", "len", "repr", "str", "int", "float", "bool", "complex", "format", "isinstance", "issubclass", "type",
  "id", "hash", "abs", "round", "min", "max", "sum", "sorted", "list", "tuple", "set", "frozenset", "dict", "range", "enumerate",
  "zip", "any", "all", "hasattr", "ascii", "bin", "hex", "oct", "chr", "ord", "divmod", "pow", "open"]);
const OPAQUE = new Set(["exec", "eval", "globals", "vars", "locals", "__import__", "compile"]);

export function moduleEffects(code: string, opts: { sage?: boolean } = {}): Effects {
  let tree: any;
  try {
    tree = parse(opts.sage ? preparse(code) : code, "exec", opts.sage ? { sage: true } : {});
  } catch {
    return { mutate: [], call: [], pass: [], all: true };
  }
  return effectsOf(tree);
}

interface Scope {
  // a name's possible values as chains (an alias, or several); a local bound to anything else has []
  names: Map<string, Chain[]>;
  locals: Set<string>;
  parent: Scope | null;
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

export function effectsOf(tree: any): Effects {
  const fx: Effects = { mutate: [], call: [], pass: [], all: false };
  const top: Scope = { names: new Map(), locals: new Set(), parent: null };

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
  // an expression's chains (what it may be), or null: it makes a new value
  const chainOf = (e: any, scope: Scope): Chain[] | null => {
    if (!e) return null;
    switch (e._type) {
      case "Name": return resolve(e.id, scope);
      case "Starred": case "NamedExpr": return chainOf(e.value, scope);
      case "Attribute": {
        const base = chainOf(e.value, scope);
        return base && base.map((c) => ({ root: c.root, path: [...c.path, { a: e.attr }] }));
      }
      case "Subscript": {
        const base = chainOf(e.value, scope);
        const s = e.slice;
        const step: Step = s?._type === "Constant" && (typeof s.value === "string" || typeof s.value === "number") ? { k: s.value } : { any: true };
        return base && base.map((c) => ({ root: c.root, path: [...c.path, step] }));
      }
      case "IfExp": return [...(chainOf(e.body, scope) ?? []), ...(chainOf(e.orelse, scope) ?? [])];
      case "BoolOp": return e.values.flatMap((v: any) => chainOf(v, scope) ?? []);
    }
    return null;
  };
  // every chain an expression reads (a receiver or target the code can't follow: what it reads decides)
  const chainsIn = (e: any, scope: Scope): Chain[] => {
    const out: Chain[] = [];
    const visit = (n: any) => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) { for (const x of n) visit(x); return; }
      if (n._type === "Name" || n._type === "Attribute" || n._type === "Subscript") {
        const c = chainOf(n, scope);
        if (c) { out.push(...c); return; }
      }
      if (n._type === "Lambda") return;
      for (const k of Object.keys(n)) if (k !== "_type" && typeof n[k] === "object") visit(n[k]);
    };
    visit(e);
    return out;
  };
  const mutateOf = (e: any, scope: Scope) => fx.mutate.push(...(chainOf(e, scope) ?? chainsIn(e, scope)));
  // the values a call is given (a container display passes its elements on)
  const passOf = (a: any, scope: Scope): void => {
    if (!a) return;
    switch (a._type) {
      case "List": case "Tuple": case "Set": for (const x of a.elts) passOf(x, scope); return;
      case "Dict": for (const x of [...a.keys, ...a.values]) passOf(x, scope); return;
      case "Starred": passOf(a.value, scope); return;
    }
    const c = chainOf(a, scope);
    if (c) fx.pass.push(...c);
  };
  const assign = (t: any, value: any, scope: Scope, aliasOk = true) => {
    if (!t) return;
    if (t._type === "Name") {
      const c = aliasOk ? chainOf(value, scope) : null;
      // (added to, never replaced: the code may take either branch)
      scope.names.set(t.id, [...(scope.names.get(t.id) ?? []), ...(c ?? [])]);
    } else if (t._type === "Tuple" || t._type === "List") {
      const pair = aliasOk && value && (value._type === "Tuple" || value._type === "List") && value.elts.length === t.elts.length;
      t.elts.forEach((x: any, i: number) => assign(x, pair ? value.elts[i] : null, scope, !!pair));
    } else if (t._type === "Starred") assign(t.value, null, scope, false);
    else if (t._type === "Attribute" || t._type === "Subscript") mutateOf(t.value, scope);
  };
  // (an element of what a loop runs over)
  const element = (iter: any): any => ({ _type: "Subscript", value: iter, slice: null });

  const fn = (node: any, scope: Scope) => {
    const inner: Scope = { names: new Map(), locals: new Set(), parent: scope };
    const args = node.args;
    for (const a of [...(args?.posonlyargs ?? []), ...(args?.args ?? []), ...(args?.kwonlyargs ?? []), args?.vararg, args?.kwarg]) if (a) inner.locals.add(a.arg);
    bound(node.body, inner.locals);
    walk(node.body, inner);
  };

  const call = (c: any, scope: Scope) => {
    const f = c.func;
    const args = [...(c.args ?? []), ...(c.keywords ?? []).map((k: any) => k.value)];
    if (f?._type === "Name") {
      const rs = resolve(f.id, scope);
      // (the builtin, not a name bound in the cell)
      if (rs.length === 1 && "g" in rs[0].root && !top.names.get(f.id)?.length) {
        if (OPAQUE.has(f.id)) fx.all = true;
        if (f.id === "setattr" || f.id === "delattr") { if (args[0]) mutateOf(args[0], scope); return; }
        if (PURE.has(f.id)) return;
      }
    }
    const callee = f?._type === "Attribute" ? f.value : f;
    fx.call.push(...(chainOf(callee, scope) ?? chainsIn(callee, scope)));
    for (const a of args) passOf(a, scope);
  };

  const walk = (n: any, scope: Scope): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { for (const x of n) walk(x, scope); return; }
    switch (n._type) {
      case "Global": fx.all = true; return;
      case "FunctionDef": case "AsyncFunctionDef":
        walk([n.decorator_list, n.args?.defaults, n.args?.kw_defaults], scope);
        fn(n, scope);
        return;
      case "Lambda":
        walk([n.args?.defaults, n.args?.kw_defaults], scope);
        fn({ args: n.args, body: [{ _type: "Expr", value: n.body }] }, scope);
        return;
      case "ClassDef":
        walk([n.decorator_list, n.bases, n.keywords], scope);
        fn({ args: null, body: n.body }, scope);
        return;
      case "Assign":
        walk(n.value, scope);
        for (const t of n.targets) { assign(t, n.value, scope); walk(t, scope); }
        return;
      case "AnnAssign":
        if (n.value) { walk(n.value, scope); assign(n.target, n.value, scope); }
        return;
      case "AugAssign":
        walk(n.value, scope);
        mutateOf(n.target._type === "Name" ? n.target : n.target.value, scope);
        walk(n.target, scope);
        return;
      case "Delete":
        for (const t of n.targets) if (t._type === "Attribute" || t._type === "Subscript") mutateOf(t.value, scope);
        break;
      case "NamedExpr": walk(n.value, scope); assign(n.target, n.value, scope); return;
      case "For": case "AsyncFor": case "comprehension":
        walk(n.iter, scope);
        assign(n.target, element(n.iter), scope);
        walk([n.ifs, n.body, n.orelse], scope);
        return;
      case "With": case "AsyncWith":
        for (const it of n.items) { walk(it.context_expr, scope); assign(it.optional_vars, null, scope, false); }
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
          if (a.name === "*") { fx.all = true; continue; }
          if (!n.module || n.level) continue;
          const name = a.asname ?? a.name;
          scope.names.set(name, [...(scope.names.get(name) ?? []), { root: { m: n.module }, path: [{ a: a.name }] }]);
        }
        return;
      case "Call": call(n, scope); break;
    }
    for (const k of Object.keys(n)) if (k !== "_type" && typeof n[k] === "object") walk(n[k], scope);
  };
  walk(tree, top);
  return fx;
}
