// Which integers of a Sage program are Sage's Integers.  Sage has two types for integers, its Integer and Python's int,
// what range, len or enumerate give: ~n is 1/n for the one and -1 - n for the other, and beside a NumPy number the one is
// an int64 of its own while the other takes the number's type.  Here both are one type at run time, so the program's
// text decides: an Integer where x can only be one, Python's int elsewhere (a parameter, a name from an earlier cell).
// An Integer is a literal, arithmetic with one beside another number, a call of a function that gives one, or a name of
// this source whose every value is one.  (What makes an Integer: the types Sage 10.10 prints.)  A real literal counts too:
// it is one of Sage's numbers, and no int, so ~ doesn't mind.

// an Integer whatever the arguments, or when one of them is one
const ALWAYS = new Set("Integer ZZ euler_phi next_prime previous_prime nth_prime random_prime gcd lcm fibonacci number_of_partitions radical".split(" "));
const WITH = new Set("binomial factorial abs prime_pi isqrt".split(" "));
// lists of Integers, likewise
const LISTS = new Set("divisors prime_divisors prime_factors primes prime_range".split(" "));
const LISTS_WITH = new Set("srange ellipsis_range ellipsis_iter".split(" "));
const ARITH = new Set("Add Sub Mult Div FloorDiv Mod BitAnd BitOr BitXor".split(" "));

type Bind = "aug" | false | (() => boolean);
// (some: a value of the name is an Integer; is: every one is; users: the names whose values name it)
interface Entry { binds: Bind[]; some: boolean; is: boolean; users: Set<Entry> }
interface Scope {
  up: Scope | null;
  kind: "def" | "class" | "comp";
  names: Map<string, Entry>;
}

const utf8 = new TextEncoder();
// (3r, 1_0r, 0x1fr: no part of a real number, 1.5r or 1e-3r, but the end of a range too, [1r..3r])
const RAW = /(?<!\w|(?<!\.)\.|[\d.][eE][+-])(?:0[xX][\da-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|\d[\d_]*)[rR](?!\w)/g;

/** Where the raw integers of Sage source (3r, a Python int) end: line and column, as the tree has them.  The tree shows 3 for
 *  3 and for 3r.  One that stands in a string or a comment is no node of the tree, so it may be among them.  The integers
 *  of a t-string's fields are Python's too. */
export function rawIntegers(source: string, tree?: any): Set<string> {
  const ends = new Set<string>();
  let line = 1, start = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (const m of source.matchAll(RAW)) {
    const end = m.index + m[0].length;
    for (let i; (i = source.indexOf("\n", start)) !== -1 && i < end; start = i + 1) line++;
    ends.add(`${line}:${utf8.encode(source.slice(start, end)).length}`); // (columns count bytes, as in Python's ast)
  }
  if (tree && /t[rR]?["']/i.test(source)) {
    const todo: [any, boolean][] = [[tree, false]];
    for (let next; (next = todo.pop()); ) {
      const [n, field] = next;
      if (Array.isArray(n)) for (const x of n) todo.push([x, field]);
      else if (n && typeof n === "object") {
        if (field && n._type === "Constant" && typeof n.value === "bigint") ends.add(`${n.end_lineno}:${n.end_col_offset}`);
        for (const k of Object.keys(n)) if (typeof n[k] === "object") todo.push([n[k], field || n._type === "TemplateStr"]);
      }
    }
  }
  return ends;
}

/** The `~` nodes of the tree whose operand is an Integer, and the operators with one beside them: 1 on the left, 2 on the
 *  right, 3 on both sides (two literals need no mark).  raw: where its raw integers end (rawIntegers). */
export function sageIntegers(tree: any, raw: Set<string>): { inverts: Set<any>; sides: Map<any, 1 | 2 | 3> } {
  const inverts = new Set<any>(), sides = new Map<any, 1 | 2 | 3>();
  const found: [any, Scope][] = [], shared = new Set<string>(); // (global and nonlocal names)

  const entries: Entry[] = [];
  const bind = (s: Scope, name: string, b: Bind) => {
    const e = s.names.get(name);
    if (e) e.binds.push(b);
    else {
      const fresh: Entry = { binds: [b], some: false, is: false, users: new Set() };
      s.names.set(name, fresh);
      entries.push(fresh);
    }
  };
  const home = (s: Scope): Scope => (s.kind === "comp" && s.up ? home(s.up) : s);

  // A name may be defined through itself, s = 0 and then s = s + v: it is an Integer if one of its values is one whatever
  // the names not yet known are, and none of the others is anything else.  So first the names with such a value, from
  // none; then, from those, the ones with another value too are taken out, and what was an Integer only through them.
  let asked: Entry | null = null, first = true;
  const nameIs = (name: string, s: Scope): boolean => {
    if (shared.has(name)) return false;
    for (let at: Scope | null = s; at; at = at.up) {
      const e = at.names.get(name);
      if (!e || (at.kind === "class" && at !== s)) continue;
      if (asked) e.users.add(asked);
      return first ? e.some : e.is;
    }
    return false;
  };
  const settle = (change: (e: Entry) => boolean) => {
    const queue = [...entries];
    for (let e; (e = queue.pop()); ) {
      asked = e;
      if (change(e)) queue.push(...e.users);
    }
    asked = null;
  };
  const solve = () => {
    settle((e) => !e.some && (e.some = e.binds.some((b) => typeof b === "function" && b())));
    for (const e of entries) e.is = e.some;
    first = false;
    settle((e) => e.is && !(e.is = e.binds.every((b) => b === "aug" || (b !== false && b()))));
  };
  // (a function's own name, unless the source gives it another meaning)
  const calls = (e: any, s: Scope, always: Set<string>, some: Set<string>): boolean => {
    if (e._type !== "Call" || e.func._type !== "Name") return false;
    // (Integer("10", base=8))
    if (e.keywords.length && !((e.func.id === "Integer" || e.func.id === "ZZ") && e.keywords.every((k: any) => k.arg === "base"))) return false;
    for (let at: Scope | null = s; at; at = at.up) if (at.names.has(e.func.id)) return false;
    return always.has(e.func.id) ? e.args.length > 0 : some.has(e.func.id) && e.args.some((a: any) => is(a, s));
  };
  // (once the names are settled each operator is asked once: a sum of n terms costs n, and it is deep on its left only)
  const known = new Map<any, boolean>();
  const is = (e: any, s: Scope): boolean => {
    if (e?._type !== "BinOp") return isOne(e, s);
    const spine: any[] = [];
    let r: boolean | undefined;
    for (; ; e = e.left) {
      if (e._type !== "BinOp") r = isOne(e, s);
      else if ((r = known.get(e)) === undefined) {
        const op = e.op._type;
        spine.push(e);
        // (a shift or a power has the type of its left side)
        if (op === "LShift" || op === "RShift" || op === "Pow") continue;
        r = ARITH.has(op) ? is(e.right, s) || undefined : false;
      }
      if (r !== undefined) break;
    }
    if (!asked) for (const x of spine) known.set(x, r);
    return r;
  };
  const isOne = (e: any, s: Scope): boolean => {
    switch (e?._type) {
      case "Constant": return typeof e.value === "bigint" && !(raw.size > 0 && raw.has(`${e.end_lineno}:${e.end_col_offset}`));
      case "Name": return nameIs(e.id, s);
      case "UnaryOp": return (e.op._type === "USub" || e.op._type === "UAdd") && is(e.operand, s);
      case "IfExp": return is(e.body, s) && is(e.orelse, s);
      case "NamedExpr": return is(e.value, s);
      case "Call": return isReal(e) || calls(e, s, ALWAYS, WITH);
    }
    return false;
  };
  const isReal = (e: any) => e.func._type === "Name" && e.func.id === "RealNumber" && e.args.length === 1 && e.args[0]._type === "Constant";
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
      case "BinOp":
        // (a long sum is deep on its left only: a loop, and no recursion)
        for (; n?._type === "BinOp"; n = n.left) {
          found.push([n, s]);
          walk(n.right, s);
        }
        return walk(n, s);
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
        found.push([n, s]);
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
  solve();
  // (the inner ones first)
  for (let i = found.length; i-- > 0; ) {
    const [n, s] = found[i];
    if (n._type === "UnaryOp") {
      if (is(n.operand, s)) inverts.add(n);
    } else if (n._type === "AugAssign") {
      const side = (n.target._type === "Name" && is(n.target, s) ? 1 : 0) | (is(n.value, s) ? 2 : 0);
      if (side) sides.set(n, side as 1 | 2 | 3);
    } else if (n.op._type !== "MatMult" && !(n.left._type === "Constant" && n.right._type === "Constant")) {
      const side = (is(n.left, s) ? 1 : 0) | (is(n.right, s) ? 2 : 0);
      if (side) sides.set(n, side as 1 | 2 | 3);
    }
  }
  return { inverts, sides };
}
