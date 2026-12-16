// Which names a cell may change state through, read from its code alone (the
// notebook's module-state setters, PR #15107 round 8). The worker maps the names
// to packages by what they are bound to after the run (web/worker.ts): a cell is
// a setter of a package if one of its names is the package, an alias of it or of
// a submodule, or one of its mutable attributes. Never by whether a value
// changed: an in-place mutation, or an assignment of the value already there,
// changes nothing visible, yet a fresh run depends on it.
//
// Conservative: an extra predecessor costs a rerun, a missed one a silently wrong
// result. These count, at any depth and also inside functions and lambdas the
// cell defines:
// - assigning, augmented-assigning or deleting an attribute or subscript
//   (`p.x = `, `p.a.b[k] = `, `p.x += `, `del p.x`), and `x += ...` on a name;
// - setattr/delattr on it;
// - calling a method through it (`p.settings.update()`, `p.items.append()`,
//   `p.f()`), or calling a name (it may be a package function);
// - passing it, or anything read from it, to a call that is not a known pure
//   builtin (the callee could mutate it);
// - `global`, exec, eval, globals(), vars(): everything the cell touches.
// A cell that only imports a package or reads from it (`print(p.settings["rate"])`,
// `y = p.rate * 2`, an f-string) sets nothing.
import { parse } from "../pyparse/src/index";
import { preparse } from "./sagepre";

// Builtins that never change their arguments (a call of one passes nothing on).
const PURE = new Set(["print", "len", "repr", "str", "int", "float", "bool", "complex", "format", "isinstance", "issubclass", "type",
  "id", "hash", "abs", "round", "min", "max", "sum", "sorted", "list", "tuple", "set", "frozenset", "dict", "range", "enumerate",
  "zip", "any", "all", "hasattr", "ascii", "bin", "hex", "oct", "chr", "ord", "divmod", "pow"]);
const OPAQUE = new Set(["exec", "eval", "globals", "vars", "locals", "__import__", "compile"]);

export interface Setters {
  /** the names (top-level, the cell's globals) state may be changed through */
  names: Set<string>;
  /** the cell may change anything (global, exec, code that doesn't parse as Python) */
  all: boolean;
}

export function moduleSetters(code: string, opts: { sage?: boolean } = {}): Setters {
  let tree: any;
  try {
    tree = parse(opts.sage ? preparse(code) : code, "exec", opts.sage ? { sage: true } : {});
  } catch {
    return { names: new Set(), all: true };
  }
  return settersOf(tree);
}

export function settersOf(tree: any): Setters {
  const names = new Set<string>();
  let all = false;
  // (every name an expression reads)
  const namesIn = (e: any) => {
    const stack = [e];
    while (stack.length) {
      const n = stack.pop();
      if (!n || typeof n !== "object") continue;
      if (Array.isArray(n)) { stack.push(...n); continue; }
      if (n._type === "Name") names.add(n.id);
      for (const k of Object.keys(n)) if (k !== "_type" && typeof n[k] === "object") stack.push(n[k]);
    }
  };
  // a chain p, p.a, p.a[k], p.a.b: its root name, or null (then every name in it counts)
  const root = (e: any): string | null => {
    while (e && (e._type === "Attribute" || e._type === "Subscript" || e._type === "Starred")) e = e.value;
    return e?._type === "Name" ? e.id : null;
  };
  const reached = (e: any) => {
    const r = root(e);
    if (r !== null) names.add(r);
    else namesIn(e);
  };
  const target = (t: any, augmented = false) => {
    if (!t) return;
    if (t._type === "Tuple" || t._type === "List") for (const x of t.elts) target(x, augmented);
    else if (t._type === "Starred") target(t.value, augmented);
    else if (t._type === "Attribute" || t._type === "Subscript") reached(t);
    // (`x += y` on a list mutates it in place)
    else if (t._type === "Name" && augmented) names.add(t.id);
  };
  const call = (c: any) => {
    const f = c.func;
    const args = [...(c.args ?? []), ...(c.keywords ?? []).map((k: any) => k.value)];
    if (f?._type === "Name") {
      if (OPAQUE.has(f.id)) all = true;
      if (f.id === "setattr" || f.id === "delattr") { if (args[0]) reached(args[0]); return; }
      if (PURE.has(f.id)) return;
      names.add(f.id);
    } else if (f?._type === "Attribute") reached(f.value);
    else namesIn(f);
    for (const a of args) {
      const r = root(a);
      if (r !== null) names.add(r);
      // (a computed argument: what it reads could be what it is, a list from p.items or p itself)
      else namesIn(a);
    }
  };
  const walk = (n: any): void => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { for (const x of n) walk(x); return; }
    switch (n._type) {
      case "Global": all = true; break;
      case "Assign": for (const t of n.targets) target(t); break;
      case "AugAssign": target(n.target, true); break;
      case "AnnAssign": if (n.value) target(n.target); break;
      case "Delete": for (const t of n.targets) target(t); break;
      case "For": case "AsyncFor": case "comprehension": target(n.target); break;
      case "With": case "AsyncWith": for (const it of n.items) target(it.optional_vars); break;
      case "Call": call(n); break;
    }
    for (const k of Object.keys(n)) if (k !== "_type" && typeof n[k] === "object") walk(n[k]);
  };
  walk(tree);
  return { names, all };
}
