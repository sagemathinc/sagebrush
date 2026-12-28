// Which `~x` of a Sage program inverts an Integer.  Sage has two types for integers: ~n is 1/n for its Integer and
// Python's -1 - n for an int, what range, len or enumerate give.  Here both are one type at run time, so the program's
// text decides: 1/n where x can only be an Integer, Python's ~ elsewhere (a parameter, a name from an earlier cell).
// An Integer is a literal, arithmetic with one beside another number, a call of a function that gives one, or a name of
// this source whose every value is one.  (What makes an Integer: the types Sage 10.10 prints.)

// an Integer whatever the arguments, or when one of them is one
const ALWAYS = new Set("Integer ZZ euler_phi next_prime previous_prime nth_prime random_prime gcd lcm fibonacci number_of_partitions radical".split(" "));
const WITH = new Set("binomial factorial abs prime_pi isqrt".split(" "));
// lists of Integers, likewise
const LISTS = new Set("divisors prime_divisors prime_factors primes prime_range".split(" "));
const LISTS_WITH = new Set("srange ellipsis_range ellipsis_iter".split(" "));
const ARITH = new Set("Add Sub Mult Div FloorDiv Mod BitAnd BitOr BitXor".split(" "));

type Bind = "aug" | false | (() => boolean);
interface Scope {
  up: Scope | null;
  kind: "def" | "class" | "comp";
  names: Map<string, { binds: Bind[]; busy: boolean; is?: boolean }>;
}

/** The `~` nodes of the tree whose operand is an Integer. */
export function integerInverts(tree: any): Set<any> {
  const out = new Set<any>(), found: [any, Scope][] = [], shared = new Set<string>(); // (global and nonlocal names)

  const bind = (s: Scope, name: string, b: Bind) => {
    const e = s.names.get(name);
    if (e) e.binds.push(b);
    else s.names.set(name, { binds: [b], busy: false });
  };
  const home = (s: Scope): Scope => (s.kind === "comp" && s.up ? home(s.up) : s);

  let depth = 0;
  const nameIs = (name: string, s: Scope): boolean => {
    if (shared.has(name)) return false;
    for (let at: Scope | null = s; at; at = at.up) {
      const e = at.names.get(name);
      if (!e || (at.kind === "class" && at !== s)) continue;
      if (e.is !== undefined) return e.is;
      // (a name defined through more than 50 others isn't followed, which keeps this off the stack's limit)
      if (e.busy || depth > 50 || e.binds.every((b) => b === "aug")) return false;
      e.busy = true;
      depth++;
      e.is = e.binds.every((b) => b === "aug" || (b !== false && b()));
      e.busy = false;
      depth--;
      return e.is;
    }
    return false;
  };
  // (a function's own name, unless the source gives it another meaning)
  const calls = (e: any, s: Scope, always: Set<string>, some: Set<string>): boolean => {
    if (e._type !== "Call" || e.func._type !== "Name" || e.keywords.length) return false;
    for (let at: Scope | null = s; at; at = at.up) if (at.names.has(e.func.id)) return false;
    return always.has(e.func.id) ? e.args.length > 0 : some.has(e.func.id) && e.args.some((a: any) => is(a, s));
  };
  const is = (e: any, s: Scope): boolean => {
    switch (e?._type) {
      case "Constant": return typeof e.value === "bigint";
      case "Name": return nameIs(e.id, s);
      case "UnaryOp": return (e.op._type === "USub" || e.op._type === "UAdd") && is(e.operand, s);
      case "BinOp": {
        const op = e.op._type;
        // (a shift or a power has the type of its left side)
        if (op === "LShift" || op === "RShift" || op === "Pow") return is(e.left, s);
        return ARITH.has(op) && (is(e.left, s) || is(e.right, s));
      }
      case "IfExp": return is(e.body, s) && is(e.orelse, s);
      case "NamedExpr": return is(e.value, s);
      case "Call": return calls(e, s, ALWAYS, WITH);
    }
    return false;
  };
  const all = (e: any, s: Scope): boolean =>
    e._type === "List" || e._type === "Tuple" || e._type === "Set" ? e.elts.length > 0 && e.elts.every((x: any) => is(x, s)) : calls(e, s, LISTS, LISTS_WITH);

  const target = (t: any, s: Scope, b: (() => boolean) | false, value?: any) => {
    if (t._type === "Name") return bind(home(s), t.id, b);
    if ((t._type === "Tuple" || t._type === "List") && (value?._type === "Tuple" || value?._type === "List") && t.elts.length === value.elts.length &&
      ![...t.elts, ...value.elts].some((x: any) => x._type === "Starred"))
      return t.elts.forEach((x: any, i: number) => target(x, s, () => is(value.elts[i], s), value.elts[i]));
    walk(t, s);
  };
  const walk = (n: any, s: Scope): void => {
    if (Array.isArray(n)) return n.forEach((x) => walk(x, s));
    if (!n || typeof n !== "object" || typeof n._type !== "string") return;
    const rest = (...skip: string[]) => { for (const k of Object.keys(n)) if (!skip.includes(k)) walk(n[k], s); };
    switch (n._type) {
      case "UnaryOp":
        if (n.op._type === "Invert") found.push([n, s]);
        return walk(n.operand, s);
      case "Name":
        if (n.ctx._type !== "Load") bind(home(s), n.id, false);
        return;
      case "Assign":
        for (const t of n.targets) target(t, s, () => is(n.value, s), n.value);
        return walk(n.value, s);
      case "AnnAssign":
        if (n.value) target(n.target, s, () => is(n.value, s), n.value);
        return rest("target");
      case "AugAssign":
        // (n += k leaves an Integer one, for a number k; a shift or a floor division too)
        if (n.target._type === "Name") bind(home(s), n.target.id, "aug");
        else walk(n.target, s);
        return walk(n.value, s);
      case "NamedExpr":
        target(n.target, s, () => is(n.value, s));
        return walk(n.value, s);
      case "For": case "AsyncFor":
        target(n.target, s, () => all(n.iter, s));
        return rest("target");
      case "Global": case "Nonlocal":
        n.names.forEach((x: string) => shared.add(x));
        return;
      case "Import": case "ImportFrom":
        for (const a of n.names) bind(home(s), a.asname ?? a.name.split(".")[0], false);
        return;
      case "ExceptHandler": case "MatchAs": case "MatchStar": case "MatchMapping": case "TypeAlias":
        for (const x of [n.name, n.rest]) if (typeof x === "string") bind(home(s), x, false);
        return rest();
      case "ClassDef": case "FunctionDef": case "AsyncFunctionDef": case "Lambda": {
        if (n.name) bind(home(s), n.name, false);
        const inner: Scope = { up: s, kind: n._type === "ClassDef" ? "class" : "def", names: new Map() };
        const a = n._type === "ClassDef" ? null : n.args;
        if (a) {
          for (const x of [...(a.posonlyargs ?? []), ...a.args, ...(a.kwonlyargs ?? []), a.vararg, a.kwarg]) if (x) bind(inner, x.arg, false);
          walk(a.defaults, s);
          walk(a.kw_defaults, s);
        }
        rest("body", "args");
        return walk(n.body, inner);
      }
      case "ListComp": case "SetComp": case "GeneratorExp": case "DictComp": {
        const inner: Scope = { up: s, kind: "comp", names: new Map() };
        for (const g of n.generators) {
          const from = g === n.generators[0] ? s : inner; // (the first is evaluated outside)
          if (g.target._type === "Name") bind(inner, g.target.id, () => all(g.iter, from));
          else for (const x of names(g.target)) bind(inner, x, false);
          walk(g.iter, from);
          walk(g.ifs, inner);
        }
        for (const k of ["elt", "key", "value"]) walk(n[k], inner);
        return;
      }
    }
    rest();
  };
  const names = (t: any): string[] => (t._type === "Name" ? [t.id] : t._type === "Starred" ? names(t.value) : (t.elts ?? []).flatMap(names));

  walk(tree, { up: null, kind: "def", names: new Map() });
  for (const [n, s] of found) if (is(n.operand, s)) out.add(n);
  return out;
}
