// Python AST -> JavaScript.  See PLAN.md for the value representation and
// the shapes of generated code.

import { worthWatching } from "./jit/watch";
import * as A from "./ast";
import { Scope, resolve, Resolution, SyntaxErr, implicitClassDict, defaultKey, USE, annotationOnly, closureNames, sortedNames } from "./scope";

const BIN: Record<string, string> = { "+": "add", "-": "sub", "*": "mul", "/": "truediv", "//": "floordiv", "%": "mod", "**": "pow", "<<": "lshift", ">>": "rshift", "&": "and", "|": "or", "^": "xor", "@": "matmul", "sage/": "sagediv", "sage**": "sagepow" };
const CMP: Record<string, string> = { "<": "lt", "<=": "le", ">": "gt", ">=": "ge", "==": "eq", "!=": "ne" };
const UNARY: Record<string, string> = { "-": "neg", "+": "pos", "~": "invert", "sage~": "sageinvert" };
// an __annotate__'s format parameter: a JS name no source name compiles to
const ANNOT_FORMAT = "$afmt";

const REUSING = new Set(["add", "sub", "mul", "truediv"]);
// The operators that read a Sage number beside a NumPy one (runtime/index.ts, SAGE_OPS): besides / and ** of Sage source
const SAGE_NP = new Set(["add", "sub", "mul", "floordiv", "mod", "lshift", "rshift", "and", "or", "xor"]);
const FRESH_OPS = new Set(["add", "sub", "mul", "truediv", "floordiv", "mod", "pow"]);
const tmpOperand = (e: A.Expr) => (e.k === "BinOp" && FRESH_OPS.has(BIN[e.op])) || (e.k === "UnaryOp" && e.op === "-");

export const q = (s: string) => JSON.stringify(s);

// A docstring as CPython 3.13+'s compiler keeps it: tabs expanded to 8
// columns; the first line's leading spaces dropped; then the later lines'
// common indentation, the fewest leading spaces among those with anything
// else on them, dropped from each (a line of spaces only loses at most that
// many) (test/docstring_clean_cases.py)
export function cleanDoc(doc: string): string {
  if (doc.includes("\t")) {
    let out = "", col = 0;
    for (const ch of doc) {
      if (ch === "\t") {
        const n = 8 - (col % 8);
        out += " ".repeat(n);
        col += n;
      } else {
        out += ch;
        col = ch === "\n" || ch === "\r" ? 0 : col + 1;
      }
    }
    doc = out;
  }
  const lines = doc.split("\n");
  const spaces = (l: string) => {
    let n = 0;
    while (n < l.length && l[n] === " ") n++;
    return n;
  };
  let margin = Infinity;
  for (let i = 1; i < lines.length; i++) {
    const n = spaces(lines[i]);
    if (n < lines[i].length) margin = Math.min(margin, n);
  }
  if (margin === Infinity) margin = 0;
  lines[0] = lines[0].slice(spaces(lines[0]));
  for (let i = 1; i < lines.length; i++) lines[i] = lines[i].slice(Math.min(margin, spaces(lines[i])));
  return lines.join("\n");
}
const JS_ID = /^[\p{ID_Start}_$][\p{ID_Continue}$‌‍]*$/u;
// Python names in JS: locals get a `$` suffix, which no Python name can
// contain, so they never collide with runtime helpers or temporaries.
export function js(id: string): string {
  if (JS_ID.test(id)) return id + "$";
  return "u" + [...id].map((c) => c.codePointAt(0)!.toString(16)).join("_") + "$";
}
const prop = (id: string) => (/^[A-Za-z_$][\w$]*$/.test(id) ? "." + id : `[${q(id)}]`);

interface Line {
  text: string;
  py: number;
}

// One compiled JS function: module body, def, lambda, class body, comprehension.
class Fn {
  // (whether it, or a function inside it, reads or writes __class__: its class cell or a free __class__, as by
  // super(); CPython's free __class__, which sys._sagebrush_class_cell gives)
  usesClass = false;
  temps: string[] = []; // every temporary declared in this JS function
  free: string[] = []; // temporaries available for reuse
  inUse: string[] = [];
  assigned = new Set<string>();
  buf: Line[] = [];
  loops: { label: string | null }[] = [];
  // the method calls whose arguments are being compiled: the temporary that holds the object, once one needs it
  lookups: { t: string | null; attr: string }[] = [];
  // a module's or class body's annotated names: each statement's index, and
  // how one is marked executed (the module's __conditional_annotations__,
  // or the class body's own set)
  annots: { index: Map<A.Stmt, number>; mark: (i: number) => string } | null = null;
  constructor(
    public scope: Scope,
    public parent: Fn | null,
    public selfName: string, // JS name of the function, for prologue references
    // the Python name of its first positional parameter, for super() (".0"
    // for a generator expression, whose first argument is its iterator; a
    // list, set or dict comprehension has its function's, being inlined in
    // CPython)
    public firstParam: string | null
  ) {}
}

// One level of the generated code's indentation: none, since every byte of the precompiled library is downloaded
// and nothing reads JS columns (tracebacks map by line, the lineMap).  "  " makes the output readable when debugging.
const PAD = "";
// The hoisted constants of a module's own code that are JS constants; the rest are elements of $KA (hoist)
const MODULE_SITES = 4096;

export interface Compiled {
  code: string;
  lineMap: number[];
  /** The __future__ features it is compiled with (src/frontend.ts; none for the library's). */
  future?: number;
  /** Its functions know their script ($src). */
  stamped?: boolean;
}

export class Emitter {
  fn!: Fn;
  indent = 0;
  line = 1;
  hoisted: string[] = [];
  private moduleSites = 0;
  // (whether a class body reads a global through $M)
  private usesM = false;
  // (the __future__ features the code is compiled with, its functions' co_flags too)
  private future = 0;
  private counter = 0;
  private cells = 0;

  constructor(
    private top: Scope,
    private builtinNames: Set<string>,
    private moduleName: string,
    /** Functions with loops may be compiled without a marker (src/jit/auto.ts). */
    private auto = false,
    /** Its functions know the script they are from: the compiler reads their source there (src/jit/compiler.ts). */
    private stamped = false,
    /** A module of the library or of a package: its sites' functions are shared (src/runtime/object.ts siteMaker). */
    private library = false,
    // Code recorded for other engines must choose its read at run time too.
    private poll: "plain" | "atomic" | "portable" = "plain"
  ) {}

  private get intrCheck() { return this.poll === "atomic" ? ATOMIC_CHECK : this.poll === "portable" ? POLL_CHECK : INTR_CHECK; }

  // ------------------------------------------------------------ output

  w(text: string) {
    this.fn.buf.push({ text: PAD.repeat(this.indent) + text, py: this.line });
  }
  // Temporaries live until the end of the statement that allocated them
  // (compound statements: until the end of their body), then are reused.
  temp(): string {
    let t = this.fn.free.pop();
    if (t === undefined) {
      t = "$" + ++this.counter;
      this.fn.temps.push(t);
    }
    this.fn.inUse.push(t);
    return t;
  }
  // (the module's own code is one JS function, and an engine gives each constant only that function uses a slot of its
  // stack frame: V8 refused to enter a script of about 700 long lines, whose 120,000 call sites filled the stack. The
  // ones past a bound are in an array)
  hoist(expr: string): string {
    if (this.fn.parent === null && ++this.moduleSites > MODULE_SITES) {
      const name = `$KA[${this.moduleSites - MODULE_SITES - 1}]`;
      this.hoisted.push(`${this.moduleSites === MODULE_SITES + 1 ? "const $KA = []; " : ""}${name} = ${expr};`);
      return name;
    }
    const name = "$K" + this.hoisted.length;
    this.hoisted.push(`const ${name} = ${expr};`);
    return name;
  }

  site(kind: string, name: string, n?: number): string {
    return this.hoist(`R.${kind}(${q(name)}${n === undefined ? "" : ", " + n}${this.library ? ", 1" : ""})`);
  }
  fail(msg: string, line = this.line): never {
    throw new SyntaxErr(msg, line);
  }

  // ------------------------------------------------------------ names

  private moduleNames: Set<string> | null = null;
  moduleBinds(id: string): boolean {
    if (this.moduleNames === null) {
      this.moduleNames = new Set(this.top.bound);
      for (const s of allScopes(this.top)) for (const g of s.globals) this.moduleNames.add(g);
    }
    return this.moduleNames.has(id);
  }

  load(id: string, raw = false, alt = id): string {
    // (naming super in a function of a class gives the class its cell, as in
    // CPython, whatever the name is used for)
    if (id === "super" && this.fn.scope.kind !== "class" && this.fn.scope.kind !== "module") {
      const r = resolve(this.fn.scope, "__class__");
      if (r.kind === "classcell" || r.kind === "free") this.useClass(r.kind === "free" ? r.scope : null);
      if (r.kind === "classcell") this.cellOf(r.scope);
    }
    const r = resolve(this.fn.scope, id);
    // (a class body reading a name it declares nonlocal: its namespace first (a prepared one may have it), then the
    // cell, as CPython's LOAD_FROM_DICT_OR_DEREF; a store still goes to the cell)
    if (!raw && this.fn.scope.kind === "class" && (r.kind === "free" || r.kind === "classcell") && this.fn.scope.nonlocals.has(id)) return this.loadRes({ kind: "class", outer: r } as any, id);
    return this.loadRes(r, id, false, alt);
  }
  // the JS name of a class's cell (scope.ts: cellName), the class now making one
  cellOf(cls: Scope): string {
    if (cls.cellName === null) cls.cellName = `$cc${this.cells++}`;
    return cls.cellName;
  }
  // The namespace a global name is read, written and deleted in: $g, the
  // module's namespace, at its top level (an inlined list, set or dict
  // comprehension's too, as CPython's); $G, its globals, everywhere else
  // (functions, lambdas, generator expressions, class bodies) and for a
  // name the top level declares global. They differ only for exec and eval
  // with separate globals and locals, where $g reads the locals, then the
  // globals, and writes the locals (CPython's LOAD_NAME and STORE_NAME),
  // and a function defined there sees only the globals.
  gns(id: string): string {
    const cur = this.fn.scope;
    let s = cur;
    const comp = s.kind === "comp" && !s.isGenerator;
    // (a walrus target of a top-level comprehension is the globals' in that
    // comprehension, reads and writes alike, declared global or not:
    // CPython's symbol table does not count it as the top level's local,
    // CORR-756-1; only that comprehension's own targets, not those of one
    // inside or around it, CORR-7D2-1)
    const walrus = comp && cur.walrusTargets.has(id);
    while (s.kind === "comp" && !s.isGenerator && s.parent !== null) s = s.parent;
    if (s.kind !== "module") return "$G";
    // (an inlined comprehension at the top level reads the top level's
    // namespace even for a name declared global there, as CPython's,
    // CORR-C0F-1; the top level itself uses the globals for a name
    // declared global there or in any scope inside, CORR-C0F-2)
    if (comp) return walrus ? "$G" : "$g";
    return s.globals.has(id) || this.globalAnywhere().has(id) || this.moduleWalrus().has(id) ? "$G" : "$g";
  }
  // the names a comprehension's walrus binds at the module's top level (in
  // one there, or nested in one, a generator expression's too): CPython's
  // symbol table makes them the top level's globals, its loads, stores and
  // deletes of them the globals' outside comprehensions
  private walrusNames: Set<string> | null = null;
  moduleWalrus(): Set<string> {
    if (this.walrusNames === null) {
      this.walrusNames = new Set();
      for (const s of allScopes(this.top)) {
        let p: Scope | null = s;
        while (p !== null && p.kind === "comp") p = p.parent;
        if (p !== s && p !== null && p.kind === "module") for (const n of s.walrusTargets) this.walrusNames.add(n);
      }
    }
    return this.walrusNames;
  }
  // the names some scope of this module declares global
  private globalNames: Set<string> | null = null;
  globalAnywhere(): Set<string> {
    if (this.globalNames === null) {
      this.globalNames = new Set();
      for (const s of allScopes(this.top)) for (const n of s.globals) this.globalNames.add(n);
    }
    return this.globalNames;
  }
  // (nameLoad: a class body's read past its namespace, LOAD_NAME's, whose
  // globals are their storage; alt: that read's name, A.Name's)
  loadRes(r: Resolution, id: string, nameLoad = false, alt = id): string {
    switch (r.kind) {
      case "local":
        return this.fn.assigned.has(id) && !this.fn.scope.deleted.has(id) && !this.innerNonlocals(this.fn.scope).has(id) ? js(id) : `(${js(id)} !== undefined ? ${js(id)} : ${this.unbound(id)})`;
      case "free":
        if (id === "__class__") this.useClass(r.scope);
        // (the fake-globals run's: a name of the __annotate__ function's own closure (not one a lambda in an
        // annotation binds), unbound, or any when it doesn't evaluate, a stringifier with its cell)
        if (this.fwdMode && this.fwdScope !== null && this.fwdClosure(r.scope)) {
          this.fwdFree.add(id);
          return `(R.fwdAll() || ${js(id)} === undefined ? R.fwdName(${q(id)}, $fcells()[${q(id)}]) : ${js(id)})`;
        }
        // (read in a comprehension inlined into the function that binds it, it is that function's own)
        for (let c = this.fn.scope; c.inlined && c.parent !== null; c = c.parent) if (c.parent === r.scope) return `(${js(id)} !== undefined ? ${js(id)} : ${this.unbound(id)})`;
        return `(${js(id)} !== undefined ? ${js(id)} : unboundFree(${q(id)}))`;
      case "global": {
        const t = this.temp();
        // (the globals' loads, $GL, where they are $G: LOAD_GLOBAL's; then
        // the code's builtins, $B)
        const ns = this.gns(id) === "$G" ? (nameLoad ? "$G" : "$GL") : "$g";
        // (the fake-globals run's, an annotation's FORWARDREF: a name its globals and builtins don't have, a
        // stringifier (R.fwdMiss); any name, when the run doesn't evaluate)
        const all = (load: string) => (this.fwdMode ? `(R.fwdAll() ? R.fwdName(${q(id)}, null) : ${load})` : load);
        // (a miss: $N, builtinName with $G, whose lazy names, Sage mode's session's, it may still find)
        const miss = (m: string) => (this.fwdMode ? `R.fwdMiss(() => ${m}, ${q(id)})` : m);
        // (a class body's own read, LOAD_NAME's: $M, R.nameLoad, the globals' storage and then the builtins, read
        // once each; never an annotation scope's, whose reads are LOAD_GLOBAL's)
        if (nameLoad && ns === "$G" && !this.fwdMode && this.fn.scope.kind === "class") {
          this.usesM = true;
          return `$M(${q(id)})`;
        }
        // (a builtin's name missed in both: unbound, the builtins read once, as CPython's LOAD_GLOBAL)
        if (!this.moduleBinds(id) && this.builtinNames.has(id)) return all(`((${t} = ${ns}${prop(id)}) !== undefined ? ${t} : (${t} = $B${prop(id)}) !== undefined ? ${t} : ${this.fwdMode ? miss(`$N(${q(id)})`) : `R.unboundName(${q(id)})`})`);
        return all(`((${t} = ${ns}${prop(id)}) !== undefined ? ${t} : ${miss(`$N(${q(id)})`)})`);
      }
      case "class": {
        if (id[0] === "$") return this.classTemp(id);
        // (one read of the namespace: a prepared one's __getitem__ once)
        const t = this.temp();
        const load = `((${t} = $ns.get(${q(id)})) !== undefined ? ${t} : ${this.loadRes(alt === id ? r.outer : { kind: "global" }, alt, true)})`;
        return this.fwdMode ? `(R.fwdAll() ? R.fwdName(${q(id)}, null) : ${load})` : load;
      }
      case "classcell":
        this.useClass();
        return `classCellGet(${this.cellOf(r.scope)})`;
    }
  }
  // The error of reading a local that is not bound. In an argument of a call of a method, the method is looked up only
  // after the arguments, where CPython looks it up before: an object without it is the error that comes first.
  unbound(id: string): string {
    return `unboundLocal(${[q(id), ...this.fn.lookups.flatMap((l) => [(l.t ??= this.temp()), q(l.attr)])].join(", ")})`;
  }
  // The names scopes inside `scope` declare nonlocal: a call can unbind
  // them (`nonlocal x; del x`), so an assignment seen here does not make
  // them bound afterwards
  innerNonlocals(scope: Scope): Set<string> {
    let r = this.innerNonlocalsOf.get(scope);
    if (r === undefined) {
      r = new Set<string>();
      const walk = (s: Scope) => {
        for (const c of s.children.values()) {
          for (const n of c.nonlocals) r!.add(n);
          walk(c);
        }
      };
      walk(scope);
      this.innerNonlocalsOf.set(scope, r);
    }
    return r;
  }
  innerNonlocalsOf = new Map<Scope, Set<string>>();
  // A statement storing `value` into a name, which is bound from there on, unless the store may not run (certain
  // false). A name the function deletes somewhere is never taken as bound (loadRes): a loop or a try can come back.
  storeName(id: string, value: string, certain = true): string {
    const r = resolve(this.fn.scope, id);
    switch (r.kind) {
      case "local":
        if (certain) this.fn.assigned.add(id);
        return `${js(id)} = ${value};`;
      case "free":
        if (id === "__class__") this.useClass(r.scope);
        return `${js(id)} = ${value};`;
      case "global":
        return `${this.gns(id)}${prop(id)} = ${value};`;
      case "class":
        if (id[0] === "$") return `${this.classTemp(id)} = ${value};`;
        return `$ns.set(${q(id)}, ${value});`;
      case "classcell":
        // (nonlocal __class__)
        this.useClass();
        return `${this.cellOf(r.scope)}.v = ${value};`;
    }
  }

  // A lazy __annotate__(format, /) for `entries` (CPython 3.14's, PEP
  // 649/749), in annotation scope `as` (src/scope.ts): its own JS function
  // inside this one, its names resolved as CPython's annotation scope's (an
  // enclosing function's locals as closures, the globals as a function's,
  // a class's namespace first); an entry with a gate only if that is true
  // (an annotated statement executed). Returns the temp holding it.
  // (a function's is named for it: f.__annotate__, as CPython 3.14.8's; a
  // class body's or module's for the scope)
  // (compiling an annotation for its FORWARDREF format: loadRes's misses are ForwardRefs)
  fwdMode = false;
  fwdFree = new Set<string>();
  // (the __annotate__ function's scope while its fake-globals branch is compiled; a variable of a scope around it is
  // its closure's)
  fwdScope: Scope | null = null;
  fwdClosure(binder: Scope): boolean {
    for (let s: Scope | null = this.fwdScope; s !== null; s = s.parent) if (s === binder) return s !== this.fwdScope;
    return false;
  }
  annotateFn(as: Scope, entries: { key: string; expr: A.Expr; gate: string | null }[], owner: string | null = null): string {
    const s = this.fn.scope;
    const qual = owner !== null ? `${owner}.__annotate__` : (s.kind === "module" ? "" : s.kind === "function" ? `${s.qualname}.<locals>.` : `${s.qualname}.`) + "__annotate__";
    const line = this.line;
    const fmt = ANNOT_FORMAT;
    // (a class's: its __classdict__, the class body's one cell's dict)
    const cd = this.classDictOf(as);
    const { lines, decls } = this.nested(as, "__annotate__$", null, [], () => {
      // (VALUE and VALUE_WITH_FAKE_GLOBALS, as CPython's; and annotationlib's run of it with fake globals, which
      // CPython makes with its code object, for FORWARDREF and STRING)
      this.w(`const $fmt = R.annotateFormat(${fmt}, __annotate__$);`);
      if (cd !== null) this.w(`const ${js("__classdict__")} = R.classDict(${cd});`);
      this.w("const $d = newDict();");
      // (3: the fake-globals run, annotationlib's FORWARDREF (R.annotateFormat): the names read past the
      // annotations' scope, its free variables, each by a cell, one per variable of the frame, _build_closure's)
      this.w("if ($fmt === 3) {");
      this.indent++;
      this.w("R.fwdCells($fcells);");
      const free = this.fwdFree, fscope = this.fwdScope;
      this.fwdMode = true;
      this.fwdFree = new Set();
      this.fwdScope = this.fn.scope;
      try {
        for (const e of entries) {
          this.line = e.expr.line;
          const set = `dictSet($d, ${q(e.key)}, ${this.ex(e.expr)});`;
          this.w(e.gate === null ? set : `if (${e.gate}) ${set}`);
        }
        // (one cell for each variable, made once in the frame that binds it: every __annotate__ there reads the same)
        const cells = [...this.fwdFree].map((n) => {
          // (in a class body, the name past the class's namespace: the variable of the function around it)
          let r = resolve(this.fn.scope, n);
          while (r.kind === "class") r = r.outer;
          let f: Fn | null = this.fn;
          while (f !== null && r.kind === "free" && f.scope !== r.scope) f = f.parent;
          const v = `$fc_${js(n)}`;
          if (f !== null && !f.temps.includes(v)) f.temps.push(v);
          return `${q(n)}: (${v} ??= varCell(() => ${js(n)}, (v) => (${js(n)} = v)))`;
        });
        this.w(`function $fcells() { return ${cells.length ? `{ ${cells.join(", ")} }` : "null"}; }`);
      } finally {
        this.fwdMode = false;
        this.fwdFree = free;
        this.fwdScope = fscope;
      }
      this.w("return $d;");
      this.indent--;
      this.w("}");
      for (const e of entries) {
        this.line = e.expr.line;
        const set = `dictSet($d, ${q(e.key)}, ${this.ex(e.expr)});`;
        this.w(e.gate === null ? set : `if (${e.gate}) ${set}`);
      }
      this.w("return $d;");
    });
    this.line = line;
    const t = this.temp();
    this.w(`${t} = defn(function __annotate__$(${fmt}) {`);
    this.indent++;
    if (decls.length) this.w(`let ${decls.join(", ")};`);
    this.indent--;
    this.splice(lines);
    this.w(`}, "__annotate__", ${q(qual)}, $G.__name__, null, null, R.annotateSig, null, $g);`);
    return t;
  }

  // (a scope seeing a class's namespace: the JS name of that class's
  // __classdict__ cell, the class body made it; else null)
  classDictOf(sc: Scope): string | null {
    return implicitClassDict(sc) ? (sc.classView!.classDictName ??= `$cd${this.cells++}`) : null;
  }

  // (PEP 695) A lazily evaluated part of a generic, as CPython 3.14's: a
  // type parameter's bound, constraints or default, or a type alias's value,
  // in annotation scope `key`; a function named `name`, (format=1, /),
  // computing it when called; unpack: a starred default's one item.
  // Returns the temp holding it.
  lazyFn(key: object, name: string, e: A.Expr, unpack = false): string {
    const as = this.fn.scope.child(key);
    const fmt = ANNOT_FORMAT;
    const self = js(name) + "$";
    const cd = this.classDictOf(as);
    const line = this.line;
    const { lines, decls } = this.nested(as, self, null, [], () => {
      this.w(`R.annotateFormat(${fmt});`);
      if (cd !== null) this.w(`const ${js("__classdict__")} = R.classDict(${cd});`);
      this.line = e.line;
      this.w(`return ${unpack ? `unpack(${this.ex(e)}, 1)[0]` : this.ex(e)};`);
    });
    this.line = line;
    const t = this.temp();
    this.w(`${t} = defn(function ${self}(${fmt}) {`);
    this.indent++;
    this.w(`if (arguments.length > 1) tooManyArgs(${self}, arguments.length);`);
    this.w(`if (${fmt} === undefined) ${fmt} = dflt(${self}, 0, 1, "format");`);
    if (decls.length) this.w(`let ${decls.join(", ")};`);
    this.indent--;
    this.splice(lines);
    this.w(`}, ${q(name)}, ${q(as.qualname)}, $G.__name__, [1], null, R.annotateSig, null, $g);`);
    return t;
  }

  // (PEP 695) A generic's type parameters' scope, as CPython 3.14's
  // <generic parameters of NAME>: a JS function called at once, binding the
  // parameters as its locals (each made with its lazy parts, then its
  // default, then bound, in order), so what `inner` makes in it, given the
  // JS expression of their tuple, sees them as closures. inner returns the
  // JS expression of what it made, which this returns, in a temp.
  typeParamsScope(params: A.TypeParam[], inner: (tps: string) => string): string {
    const tp = this.fn.scope.child(params);
    const cd = this.classDictOf(tp);
    const { lines, decls } = this.nested(tp, "", null, [], () => {
      if (cd !== null) this.w(`const ${js("__classdict__")} = R.classDict(${cd});`);
      for (const t of params) {
        this.line = t.line;
        let v: string;
        if (t.kind === "TypeVar") {
          const b = t.bound !== null ? this.lazyFn(t, t.name, t.bound) : "null";
          v = t.bound !== null && t.bound.k === "Tuple" ? `R.$i.typevar(${q(t.name)}, null, ${b})` : `R.$i.typevar(${q(t.name)}, ${b}, null)`;
        } else v = `R.$i.${t.kind === "ParamSpec" ? "paramspec" : "typevartuple"}(${q(t.name)})`;
        if (t.default !== null) {
          const starred = t.default.k === "Starred";
          v = `R.$i.typeparam_default(${v}, ${this.lazyFn(defaultKey(t), t.name, starred ? (t.default as any).value : t.default, starred)})`;
        }
        this.w(this.storeName(t.bind, v));
      }
      const tps = this.temp();
      this.w(`${tps} = tuple([${params.map((t) => js(t.bind)).join(", ")}]);`);
      this.w(`return ${inner(tps)};`);
    });
    const lets = [...params.map((t) => js(t.bind)), ...decls];
    const t = this.temp();
    this.w(`${t} = (function () {`);
    this.indent++;
    this.w(`let ${[...new Set(lets)].join(", ")};`);
    this.indent--;
    this.splice(lines);
    this.w("})();");
    return t;
  }

  // `type NAME[T, ...] = value` (PEP 695): a typing.TypeAliasType of NAME,
  // its type parameters and its value's lazy function, as CPython's
  typeAlias(st: Extract<A.Stmt, { k: "TypeAlias" }>) {
    const make = (tps: string) => `R.$i.typealias(${q(st.name)}, ${tps}, ${this.lazyFn(st, st.name, st.value)})`;
    const v = st.typeParams.length ? this.typeParamsScope(st.typeParams, make) : make("null");
    this.w(this.storeName(st.name, v));
  }

  // (a stringized annotation stored as it executes: __annotations__[name] =
  // its string, the name looked up as the body looks it up)
  futureMark(index: Map<A.Stmt, number>, i: number): string {
    const st = [...index].find(([, j]) => j === i)![0] as any;
    return `setitem(${this.load("__annotations__")}, ${q(st.target.id)}, ${q(st.annotation.value.v)});`;
  }

  // A temp the front end made ("$" names: match's subject and captures) in
  // a class body: a JS variable of the body's function, not the namespace
  // (CPython's are on its stack, never in the class's __dict__)
  classTemp(id: string): string {
    const v = js(id);
    if (!this.fn.temps.includes(v)) this.fn.temps.push(v);
    return v;
  }

  // An except clause's name at its end: None, then deleted, through the
  // namespace's own operations (a locals mapping sees both, CORR-FBF-1)
  clearName(id: string): string {
    const r = resolve(this.fn.scope, id);
    if (r.kind === "global") return `${this.gns(id)}${prop(id)} = null; R.delName(${this.gns(id)}, ${q(id)});`;
    if (r.kind === "class") return `$ns.set(${q(id)}, null); if (!$ns.delete(${q(id)})) R.unboundName(${q(id)});`;
    return this.storeName(id, "undefined");
  }

  // ------------------------------------------------------------ expressions

  ex(e: A.Expr): string {
    switch (e.k) {
      case "Name":
        return e.sage ? `R.sageForm(${this.load(e.id, false, e.alt)})` : this.load(e.id, false, e.alt);
      case "Const":
        return this.constant(e.value);
      case "FString":
        return this.fstring(e.parts);
      case "BinOp": {
        // an operand that is itself an operator expression may be a
        // temporary array the operation can reuse (FRESH in runtime/ops.ts)
        const w = (tmpOperand(e.left) ? 1 : 0) | (tmpOperand(e.right) ? 2 : 0);
        const op = (e.sage && SAGE_NP.has(BIN[e.op]) ? "s" : "") + BIN[e.op], side = e.sage ? `, ${e.sage}` : "";
        if (w && REUSING.has(BIN[e.op])) return `${op}T(${this.ex(e.left)}, ${this.ex(e.right)}, ${w}${side})`;
        return `${op}(${this.ex(e.left)}, ${this.ex(e.right)}${side})`;
      }
      case "UnaryOp":
        if (e.op === "not") return `!${this.bool(e.operand)}`;
        return `${UNARY[e.op]}(${this.ex(e.operand)})`;
      case "BoolOp": {
        let code = this.ex(e.values[e.values.length - 1]);
        for (let i = e.values.length - 2; i >= 0; i--) {
          const t = this.temp();
          const v = this.ex(e.values[i]);
          code = e.op === "and" ? `(truth(${t} = ${v}) ? ${code} : ${t})` : `(truth(${t} = ${v}) ? ${t} : ${code})`;
        }
        return code;
      }
      case "Compare":
        return this.compare(e);
      case "IfExp":
        return `(${this.bool(e.test)} ? ${this.ex(e.body)} : ${this.ex(e.orelse)})`;
      case "Call":
        return this.call(e);
      case "Attribute":
        return `${this.site("siteGet", e.attr)}(${this.attrOwner(e)})`;
      case "Subscript":
        return `getitem(${this.ex(e.value)}, ${this.ex(e.index)})`;
      case "Slice":
        return `new PySlice(${this.opt(e.lower)}, ${this.opt(e.upper)}, ${this.opt(e.step)})`;
      case "List":
        return this.items(e.elts, true);
      case "Tuple":
        if (e.elts.every((x) => x.k === "Const")) return this.hoist(`R.tuple(${this.items(e.elts)})`);
        return `tuple(${this.items(e.elts, true)})`;
      case "Set":
        return `newSet(${this.items(e.elts)})`;
      case "Dict": {
        const t = this.temp();
        const parts = [`${t} = newDict()`];
        e.keys.forEach((k, i) => parts.push(k === null ? `dictUpdate(${t}, ${this.ex(e.values[i])})` : `dictSet(${t}, ${this.ex(k)}, ${this.ex(e.values[i])})`));
        return `(${parts.join(", ")}, ${t})`;
      }
      case "Comp":
        return this.comprehension(e);
      case "Lambda":
        return this.lambda(e);
      case "Starred":
        this.fail("can't use starred expression here", e.line);
      case "Yield":
        return `(yield ${e.value === null ? "null" : this.ex(e.value)})`;
      case "YieldFrom":
        return `yfr(yield* yieldFrom(${this.ex(e.value)}))`;
      case "Await":
        return `yfr(yield* awaitIter(${this.ex(e.value)}))`;
      case "Intrinsic":
        return e.args === null ? `R.$i.${e.name}` : `R.$i.${e.name}(${e.args.map((a) => this.ex(a)).join(", ")})`;
      case "NamedExpr": {
        const t = this.temp();
        // (`x and (u := 1)` may not run it, and its own value is computed before)
        const target = this.storeName(e.target, t, false);
        return `(${t} = ${this.ex(e.value)}, ${target.slice(0, -1)}, ${t})`;
      }
    }
  }

  opt(e: A.Expr | null): string {
    return e === null ? "null" : this.ex(e);
  }

  // (whether bool(e) is the plain truth(ex(e)) below, not one of its boolean-context forms)
  plainTruth(e: A.Expr): boolean {
    if (e.k === "UnaryOp" && e.op === "not") return false;
    if (e.k === "BoolOp") return false;
    if (e.k === "Const" && e.value.t === "bool") return false;
    if (e.k === "Compare" && e.ops.length === 1 && ["is", "is not", "in", "not in"].includes(e.ops[0])) return false;
    return true;
  }
  // A JS boolean for a Python truth test.
  bool(e: A.Expr): string {
    if (e.k === "UnaryOp" && e.op === "not") return `!${this.bool(e.operand)}`;
    if (e.k === "BoolOp") return `(${e.values.map((v) => this.bool(v)).join(e.op === "and" ? " && " : " || ")})`;
    if (e.k === "Const" && e.value.t === "bool") return String(e.value.v);
    if (e.k === "Compare" && e.ops.length === 1 && ["is", "is not", "in", "not in"].includes(e.ops[0])) return this.compare(e);
    return `truth(${this.ex(e)})`;
  }

  // (hint: a list or tuple display, whose starred items are CPython's LIST_EXTEND, with its length hint)
  items(elts: A.Expr[], hint = false): string {
    return `[${elts.map((x) => (x.k === "Starred" ? `...${hint ? "listItems" : "toArray"}(${this.ex(x.value)})` : this.ex(x))).join(", ")}]`;
  }

  constant(c: A.Constant): string {
    switch (c.t) {
      case "int":
        if (c.v >= -9007199254740991n && c.v <= 9007199254740991n) return c.v < 0n ? `(${c.v})` : String(c.v);
        return `${c.v}n`;
      case "float": {
        const v = c.v;
        if (Number.isInteger(v)) return this.hoist(`fbox(${Object.is(v, -0) ? "-0" : String(v)})`);
        if (v !== v) return "NaN";
        if (!Number.isFinite(v)) return v > 0 ? "Infinity" : "(-Infinity)";
        return v < 0 ? `(${String(v)})` : String(v);
      }
      case "complex": {
        const v = c.v;
        return this.hoist(`new R.PyComplex(0, ${v !== v ? "NaN" : v === Infinity ? "Infinity" : String(v)})`);
      }
      case "str":
        return q(c.v);
      case "bytes":
        return this.hoist(`new R.PyBytes(Uint8Array.from(${JSON.stringify(c.v)}))`);
      case "bool":
        return String(c.v);
      case "None":
        return "null";
      case "Ellipsis":
        return "Ellipsis";
    }
  }

  fstring(parts: A.FPart[]): string {
    if (parts.length === 0) return '""';
    const pieces: string[] = [];
    for (const p of parts) {
      if (typeof p === "string") {
        pieces.push(q(p));
        continue;
      }
      const spec = p.spec === null ? '""' : this.fstring(p.spec);
      if (p.text) pieces.push(q(p.text));
      const value = p.conv === null ? this.ex(p.expr) : `formatConvert(${this.ex(p.expr)}, ${q(p.conv)})`;
      pieces.push(`fmt(${value}, null, ${spec})`);
    }
    // (fcat joins the pieces refusing to join lone surrogates into one
    // character, CORR-C4D-1; one piece is a string already)
    return pieces.length === 1 ? pieces[0] : `fcat(${pieces.join(", ")})`;
  }

  compare(e: Extract<A.Expr, { k: "Compare" }>): string {
    // x in y: x is evaluated first, though contains takes y first. (A bare name in the code is a constant or a
    // variable that is bound.)
    const contains = (x: string, y: string, fixed: boolean) => {
      if (fixed || (/^[\w$]+$/.test(x) && /^[\w$]+$/.test(y))) return `contains(${y}, ${x})`;
      const t = this.temp();
      return `(${t} = ${x}, contains(${y}, ${t}))`;
    };
    const constant = (x: A.Expr) => x.k === "Const";
    const one = (op: string, a: string, b: string, fixed: boolean): string => {
      switch (op) {
        case "in":
          return contains(a, b, fixed);
        case "not in":
          return `!${contains(a, b, fixed)}`;
        case "is":
          return b === "null" ? `(${a} === null)` : `is(${a}, ${b})`;
        case "is not":
          return b === "null" ? `(${a} !== null)` : `!is(${a}, ${b})`;
        default:
          return `${CMP[op]}(${a}, ${b})`;
      }
    };
    if (e.ops.length === 1) return one(e.ops[0], this.ex(e.left), this.ex(e.comparators[0]), constant(e.left) || constant(e.comparators[0]));
    // a < b < c: b evaluated once; stop at the first false result.
    let left = this.ex(e.left);
    const parts: string[] = [];
    for (let i = 0; i < e.ops.length; i++) {
      const last = i === e.ops.length - 1;
      const right = last ? this.ex(e.comparators[i]) : `(${this.temp()} = ${this.ex(e.comparators[i])})`;
      const rtemp = last ? right : right.slice(1, right.indexOf(" ="));
      // (after the first, the left side is evaluated already)
      parts.push(one(e.ops[i], left, right, i > 0 || constant(e.left)));
      left = rtemp;
    }
    let code = parts[parts.length - 1];
    for (let i = parts.length - 2; i >= 0; i--) {
      const t = this.temp();
      code = `(truth(${t} = ${parts[i]}) ? ${code} : ${t})`;
    }
    return code;
  }
  // ------------------------------------------------------------ calls

  call(e: Extract<A.Expr, { k: "Call" }>): string {
    const f = e.func;
    if (this.isZeroArgSuper(e)) return this.zeroArgSuper(false);
    const intro = this.introspectionCall(e);
    if (intro !== null) {
      // (guarded on the name still being the builtin's own function: a
      // locals mapping, the globals or the builtins module can bind it
      // otherwise, and CPython looks it up as any name)
      const t = this.temp();
      const id = (f as Extract<A.Expr, { k: "Name" }>).id;
      return `((${t} = ${this.load(id)}) === R.originalBuiltins${prop(id)} ? ${intro} : ${this.plainCall(e, t)})`;
    }
    const consumed = this.consumingCall(e);
    if (consumed !== null) return consumed;
    const joined = this.joinCall(e);
    if (joined !== null) return joined;
    return this.plainCall(e);
  }
  // `open(F, M).write(S)` as a statement (an expression statement, a cell's
  // displayed last one, one assignment's value, a return's): the file is opened at
  // the open call's position, written and closed at the statement, as
  // CPython's temporary is when its last reference goes, where pyjs's file
  // object would keep the data until a close, the cell's end or the
  // program's (plan-pyjs-file-visibility r7, addendum 1, then c1 + c2:
  // runtime/file-once.ts has the protocol).  F, M and S are any expressions,
  // each evaluated once, where today's code evaluates it: open, F and M
  // first; then, when open is the builtin, F an exact str and M one of w, a,
  // wb, ab (identity, typeof and ===, no Python call), the native open, else
  // today's call of open; then S, in a try whose finally closes the native descriptor
  // once, on an exception or Stop too; then the write.  Nothing is read
  // ahead of its place, so no namespace needs checking.  S with yield or
  // await isn't a site (the descriptor isn't held across a suspension).
  fileOnceShape(e: A.Expr): { o: A.Expr; f: A.Expr; m: A.Expr; s: A.Expr } | null {
    if (e.k !== "Call" || e.func.k !== "Attribute" || e.func.attr !== "write" || e.args.length !== 1 || e.keywords.length !== 0 || e.args[0].k === "Starred") return null;
    const c = e.func.value;
    if (c.k !== "Call" || c.args.length !== 2 || c.keywords.length !== 0 || c.args.some((a) => a.k === "Starred")) return null;
    // (the calls the compiler gives its caller's namespaces stay as they are)
    if (c.func.k === "Name" && ["globals", "locals", "vars", "dir", "eval", "exec", "super"].includes(c.func.id)) return null;
    if (suspends(e.args[0])) return null;
    return { o: c.func, f: c.args[0], m: c.args[1], s: e.args[0] };
  }
  fileOnceStmt(value: A.Expr, after: ((v: string) => void) | null): boolean {
    const x = this.fileOnceShape(value);
    if (x === null) return false;
    const canon = this.hoist("R.fileOnceOpen()");
    // (the declined path: today's write call, its method looked up after S
    // is evaluated as for any call of a method in pyjs; looking it up before
    // S, CPython's order, made a bound method per call and cost a near-no-op
    // writer 15 times its time)
    // (WAIVER, approved by William on 2026-10-25 at 1:20 PM PDT, "Accept
    // this one documented exception": a declined site whose open is a user
    // function returning a near-no-op writer, in a tight loop, costs 1.114
    // times the same code without the site (7 rounds of best-of-5, VM1;
    // 15.75 against 14.22 ns a call, 1.53 ns more), over the 1.01 gate;
    // every other gate passes.  A review evidence folder, fv-gates-r3-vm1/
    // g6-nosite.json)
    const call = this.site("siteCall", "write", 1);
    const [to, tf, tm, th, tobj, tv] = [this.temp(), this.temp(), this.temp(), this.temp(), this.temp(), this.temp()];
    const eo = this.ex(x.o);
    this.w(`${to} = ${eo};`);
    const ef = this.ex(x.f);
    this.w(`${tf} = ${ef};`);
    const em = this.ex(x.m);
    this.w(`${tm} = ${em}; ${th} = null;`);
    this.w(`if (${to} === ${canon} && typeof ${tf} === "string" && (${tm} === "w" || ${tm} === "a" || ${tm} === "wb" || ${tm} === "ab")) ${th} = R.fileOnceBegin(${tf}, ${tm});`);
    this.w(`else ${tobj} = typeof ${to} === "function" ? ${to}(${tf}, ${tm}) : callObj(${to}, [${tf}, ${tm}]);`);
    this.w("try {");
    this.indent++;
    // (S, evaluated once, on either branch: handed over in R.fileOnceS on the
    // native one, so that no temporary, argument or register of the frame
    // keeps it (addendum 1); passed as today's code passes it on the
    // declined one, where a slot round trip cost the near-no-op writer)
    const es = this.ex(x.s);
    this.w(`${tv} = ${th} !== null ? (R.fileOnceS.v = ${es}, R.fileOnceEnd(${th})) : ${call}(${tobj}, ${es});`);
    this.indent--;
    this.w(`} finally {`);
    this.w(`${PAD}if (${th} !== null) { R.fileOnceAbort(${th}); ${th} = null; }`);
    this.w(`${PAD}${tobj} = undefined;`);
    this.w("}");
    if (after !== null) after(tv);
    return true;
  }
  // A call of e.func, or of `callee`, the JavaScript holding it
  plainCall(e: Extract<A.Expr, { k: "Call" }>, callee?: string): string {
    const f = e.func;
    const simple = !e.args.some((a) => a.k === "Starred") && e.keywords.length === 0;
    if (simple) {
      if (f.k === "Attribute") {
        const s = this.site("siteCall", f.attr, e.args.length);
        const obj = this.attrOwner(f), l = { t: null as string | null, attr: f.attr };
        this.fn.lookups.push(l);
        const args = e.args.map((a) => this.ex(a));
        this.fn.lookups.pop();
        return `${s}(${[l.t === null ? obj : `(${l.t} = ${obj})`, ...args].join(", ")})`;
      }
      // Evaluate the callee and arguments into temporaries so the generated
      // code stays linear in the nesting depth.
      const t = this.temp();
      const pre = [`${t} = ${callee ?? this.ex(f)}`];
      const args = e.args.map((a) => {
        const at = this.temp();
        pre.push(`${at} = ${this.ex(a)}`);
        return at;
      });
      return `(${pre.join(", ")}, typeof ${t} === "function" ? ${t}(${args.join(", ")}) : callObj(${t}, [${args.join(", ")}]))`;
    }
    const fn = callee ?? this.ex(f);
    // (a lone *iterable: unpacked when the call is made, after the keywords, as CPython's CALL_FUNCTION_EX)
    const lone = e.args.length === 1 && e.args[0].k === "Starred" ? this.ex(e.args[0].value) : null;
    // (positional pieces with a *iterable among them: CPython's BUILD_LIST and LIST_EXTEND, so each iterable's length
    // hint is asked, as list_extend's)
    const pos = lone ?? this.items(e.args, true);
    const names: string[] = [], codes: string[] = [];
    for (const k of e.keywords) {
      if (k.arg !== null) {
        if (names.includes(q(k.arg))) this.fail(`keyword argument repeated: ${k.arg}`, e.line);
        names.push(q(k.arg));
      }
      codes.push(this.ex(k.value));
    }
    const ft = this.temp(), pt = this.temp();
    const args = lone === null ? pt : `R.starArgs(${pt}, ${ft})`;
    if (!e.keywords.some((k) => k.arg === null)) {
      if (lone === null) return `callKw(${fn}, ${pos}, [${names.join(", ")}], [${codes.join(", ")}])`;
      const vt = this.temp();
      return `(${ft} = ${fn}, ${pt} = ${pos}, ${vt} = [${codes.join(", ")}], callKw(${ft}, ${args}, [${names.join(", ")}], ${vt}))`;
    }
    // (with a ** mapping: the callee, the positional arguments, then the keywords in the order written, as CPython
    // builds the call's keywords dict: a mapping merged as soon as it is evaluated, keywords written together added
    // once all are evaluated; each expression emitted once)
    const nt = this.temp(), vt = this.temp();
    const steps = [`${ft} = ${fn}`, `${pt} = ${pos}`, `${nt} = []`, `${vt} = []`, ...this.kwSteps(e.keywords, (i) => codes[i], nt, vt, ft)];
    return `(${steps.join(", ")}, ${lone === null ? "" : `${pt} = ${args}, `}R.kwDone(${nt}, ${ft}), callKw(${ft}, ${pt}, ${nt}, ${vt}))`;
  }

  // A call's keywords, as CPython's codegen_subkwargs: each run of k=v evaluated (codes, emitted once), then added
  // (R.kwAdds); each ** mapping merged as soon as it is evaluated (R.kwMerge)
  // (code(i): keyword i's expression, asked for in the order written; out: each step, as it is made, so a statement
  // an expression's code writes comes before the steps after it)
  kwSteps(keywords: A.Keyword[], code: (i: number) => string, nt: string, vt: string, f: string, out?: (step: string) => void): string[] {
    const steps: string[] = [];
    const put = out ?? ((x: string) => void steps.push(x));
    let gn: string[] = [], gv: string[] = [];
    const flush = () => {
      if (gn.length) put(`R.kwAdds(${nt}, ${vt}, [${gn.join(", ")}], [${gv.join(", ")}], ${f})`);
      gn = [];
      gv = [];
    };
    keywords.forEach((k, i) => {
      if (k.arg === null) {
        flush();
        put(`R.kwMerge(${nt}, ${vt}, ${code(i)}, ${f})`);
      } else {
        gn.push(q(k.arg));
        gv.push(code(i));
      }
    });
    flush();
    return steps;
  }

  // globals(), locals(), vars(), dir(), eval() and exec() need the caller's
  // namespaces, which only the compiler knows.
  introspectionCall(e: Extract<A.Expr, { k: "Call" }>): string | null {
    const f = e.func;
    // (eval's and exec's globals and locals may be given by name, as CPython 3.13's; any other keyword, or one
    // given twice, is the builtin's to refuse)
    const byName = f.k === "Name" && (f.id === "eval" || f.id === "exec") && e.keywords.every((k) => k.arg === "globals" || k.arg === "locals" || (k.arg === "closure" && f.id === "exec"));
    // (eval or exec called with * or ** arguments: its arguments as a call's, then parsed by the builtin's rules, with
    // the caller's locals)
    const unpacked = f.k === "Name" && (f.id === "eval" || f.id === "exec") && (e.args.some((a) => a.k === "Starred") || e.keywords.some((k) => k.arg === null));
    if (f.k !== "Name" || (!unpacked && ((e.keywords.length !== 0 && !byName) || e.args.some((a) => a.k === "Starred")))) return null;
    const names = ["globals", "locals", "vars", "dir", "eval", "exec"];
    const r = resolve(this.fn.scope, f.id);
    const isGlobal = r.kind === "global" || (r.kind === "class" && r.outer.kind === "global" && (!this.fn.scope.bound.has(f.id) || annotationOnly(this.fn.scope, f.id)));
    if (!names.includes(f.id) || !isGlobal || this.moduleBinds(f.id)) return null;
    const n = e.args.length;
    if ((f.id === "vars" || f.id === "dir") && n !== 0) return null;
    if (f.id === "globals" && n === 0) return "R.globalsDict($g)";
    const scope = this.fn.scope;
    const localsExpr = (): string => {
      if (scope.kind === "module") return "R.moduleLocals($g)";
      if (scope.kind === "class") return "R.classLocals($ns)";
      // (an inlined comprehension, PEP 709: its frame is its enclosing scope's, so locals() is a function's own
      // locals (and the free variables it reads), then each enclosing inlined comprehension's variables and its own,
      // an inner one's taking a name's place; in a class or module body, the comprehensions' variables alone)
      if (scope.kind === "comp" && scope.inlined) {
        const chain: Scope[] = [];
        let b: Scope = scope;
        while (b.kind === "comp" && b.inlined && b.parent !== null) {
          chain.unshift(b);
          b = b.parent;
        }
        const names: string[] = [];
        const add = (x: string) => void (names.includes(x) || names.push(x));
        // (the names every inlined comprehension of the outermost one binds, the nested ones' too: CPython isolates
        // them for the whole comprehension, so one not bound where locals() is called is absent, the function's own
        // value of that name hidden)
        // (each such name is isolated where CPython's inlining isolates it: a nested comprehension's names merge into
        // its parent's, unless the parent reads the name, which keeps the reader's value and isolates the name at the
        // nested comprehension alone; the outermost one isolates what reaches it. A name is hidden here when its point
        // of isolation is a comprehension of this chain, the one locals() is called in or one enclosing it)
        const onChain = new Set<Scope>(chain);
        const hidden = new Set<string>();
        const reads = (c: Scope, x: string) => {
          const f = c.before.get(x);
          return f !== undefined && (f & 1) !== 0 && !c.bound.has(x);
        };
        // (the names a comprehension and the inlined ones inside it read from outside it: an inlined child's free
        // reads are its parent's too, as CPython's inlining merges them)
        const freeReads = (c: Scope): Set<string> => {
          const r = new Set<string>();
          for (const x of c.before.keys()) if (reads(c, x)) r.add(x);
          for (const k of c.children.values()) if (k.kind === "comp" && k.inlined) for (const x of freeReads(k)) if (!c.bound.has(x)) r.add(x);
          return r;
        };
        const merged = (c: Scope): Set<string> => {
          const m = new Set<string>();
          for (const x of c.bound) if (!c.globals.has(x)) m.add(x);
          const kids = [...c.children.values()].filter((k) => k.kind === "comp" && k.inlined);
          kids.forEach((k, ki) => {
            for (const x of merged(k)) {
              // (read by the parent itself, or by an earlier inlined comprehension of it, as CPython inlines them in
              // order: that reader keeps the value; a later one's read comes after the binding is merged)
              if (reads(c, x) || kids.some((k2, i) => i < ki && freeReads(k2).has(x))) {
                if (onChain.has(k)) hidden.add(x);
              } else m.add(x);
            }
          });
          return m;
        };
        for (const x of merged(chain[0])) hidden.add(x);
        const own = new Set<string>();
        for (const c of chain) for (const x of c.bound) if (!c.globals.has(x)) own.add(x);
        // (in the frame's order, as CPython's locals(): the function's own variables, the comprehensions' variables,
        // then the free variables read, the function's and the comprehensions')
        if (b.kind === "function") for (const x of b.bound) if (!b.globals.has(x)) add(x);
        for (const c of chain) for (const x of c.bound) if (!c.globals.has(x)) add(x);
        if (b.kind === "function") for (const x of b.before.keys()) if (x !== "__class__" && !own.has(x) && resolve(b, x).kind === "free") add(x);
        for (const c of chain) for (const x of c.before.keys()) if (x !== "__class__" && !own.has(x) && resolve(scope, x).kind === "free") add(x);
        // (an annotation scope's format parameter first, as its own locals() lists it; a class-visible one inlines
        // no comprehension)
        const pre = b.kind === "function" && b.annotation ? ["format"] : [];
        if (pre.length) names.unshift(...pre.filter((x) => !names.includes(x)));
        const vals = names.map((x) => {
          if (pre.includes(x) && !own.has(x)) return ANNOT_FORMAT;
          if (hidden.has(x) && !own.has(x)) return "undefined";
          const r = resolve(scope, x);
          return r.kind === "local" || r.kind === "free" ? js(x) : "undefined";
        });
        return `R.localsDict(${JSON.stringify(names)}, [${vals.join(", ")}])`;
      }
      // (in CPython's frame locals' order: the parameters, the other local variables, then the cells sorted by name,
      // then the free variables, those it reads and those a scope inside it reads, sorted by name; a free name it
      // binds (nonlocal), a free variable)
      // (a name an inlined comprehension's own cell shares: where that comprehension begins)
      const { cells, frees, moved } = closureNames(scope);
      const own = [...scope.bound].filter((x) => !scope.globals.has(x) && !frees.has(x));
      const at = (x: string, i: number) => (!scope.params.has(x) && moved.has(x) ? moved.get(x)! - 0.5 : i);
      const plain = own.map((x, i) => [x, at(x, i)] as const).filter(([x]) => scope.params.has(x) || moved.has(x) || !cells.has(x));
      const ls = [...plain.sort((a, b) => a[1] - b[1]).map(([x]) => x), ...sortedNames(own.filter((x) => !scope.params.has(x) && !moved.has(x) && cells.has(x)))];
      const vs = ls.map((x) => (resolve(scope, x).kind === "global" ? "undefined" : js(x)));
      // (an annotation scope's: its format parameter, and in a class the
      // class's namespace, __classdict__, as CPython's)
      if (scope.annotation) {
        const cd = implicitClassDict(scope);
        ls.unshift(...(cd ? ["format", "__classdict__"] : ["format"]));
        vs.unshift(...(cd ? [ANNOT_FORMAT, js("__classdict__")] : [ANNOT_FORMAT]));
      }
      // (then the free variables, those it reads and those a scope inside it reads, and __class__ when it reads the
      // name or super: the class's cell, or a variable a function between binds; an unset cell left out, as CPython's;
      // all sorted by code point, as its co_freevars)
      const free = new Map<string, string>();
      for (const x of frees) if (!ls.includes(x)) free.set(x, js(x));
      const cc = resolve(scope, "__class__");
      if (!ls.includes("__class__") && (scope.before.has("__class__") || ((scope.before.get("super") ?? 0) & USE)) && (cc.kind === "classcell" || cc.kind === "free")) {
        this.useClass(cc.kind === "free" ? cc.scope : null);
        free.set("__class__", cc.kind === "classcell" ? `${this.cellOf(cc.scope)}.v` : js("__class__"));
      }
      for (const x of sortedNames(free.keys())) {
        ls.push(x);
        vs.push(free.get(x)!);
      }
      return `R.localsDict(${JSON.stringify(ls)}, [${vs.join(", ")}])`;
    };
    if (f.id === "locals" || f.id === "vars") return n === 0 ? localsExpr() : null;
    // (at a module's top level, with a lazy namespace's names not loaded yet, Sage mode's session's: R.dirModule)
    if (f.id === "dir") return scope.kind === "module" ? "R.dirModule($g)" : `sortedKeys(${localsExpr()})`;
    if (unpacked) {
      // (the positional arguments, then each keyword in the order written, a ** mapping merged as soon as it is
      // evaluated, as plainCall's: a later keyword's expression runs after it)
      const pt = this.temp(), nt = this.temp(), vt = this.temp();
      const lone = e.args.length === 1 && e.args[0].k === "Starred";
      const steps = [`${pt} = ${lone ? this.ex((e.args[0] as any).value) : this.items(e.args, true)}`, `${nt} = []`, `${vt} = []`];
      const builtin = `R.introFn(${q(f.id)})`;
      steps.push(...this.kwSteps(e.keywords, (i) => this.ex(e.keywords[i].value), nt, vt, builtin));
      if (lone) steps.push(`${pt} = R.starArgs(${pt}, ${builtin})`);
      steps.push(`R.kwDone(${nt})`);
      const callerLocals = scope.kind === "module" ? "null" : `() => ${localsExpr()}`;
      return `(${steps.join(", ")}, R.introCall(${q(f.id)}, ${pt}, ${nt}, ${vt}, [], ${scope.kind === "module" ? "$g" : "$G"}, ${callerLocals}, $B${e.future ? `, ${e.future}` : ""}))`;
    }
    if (n < 1 || n > 3) return null;
    const slots: (A.Expr | undefined)[] = [...e.args];
    for (const k of e.keywords) {
      const at = k.arg === "globals" ? 1 : k.arg === "locals" ? 2 : 3;
      if (slots[at] !== undefined) return null;
      slots[at] = k.value;
    }
    if (e.args.length > 3 || slots.length > 4) return null;
    // (evaluated in the order written, the positional ones then the keywords, each into a temporary when keywords
    // put them out of the call's order)
    const written = [...e.args, ...e.keywords.map((k) => k.value)].map((a) => [a, this.ex(a), e.keywords.length ? this.temp() : ""] as const);
    const pre = e.keywords.length ? written.map(([, code, t]) => `${t} = ${code}`).join(", ") + ", " : "";
    const args = slots.map((a) => {
      if (a === undefined) return undefined;
      const w = written.find(([x]) => x === a)!;
      return e.keywords.length ? w[2] : w[1];
    });
    // (the caller's locals, made only if the globals and locals given are None: a function the runtime calls)
    const callerLocals = scope.kind === "module" ? "null" : slots[1] === undefined && slots[2] === undefined ? localsExpr() : `() => ${localsExpr()}`;
    const fn = f.id === "eval" ? "R.evalIn" : "R.execIn";
    // (a function's exec and eval run in its globals, $G)
    return `(${pre}${fn}(${args[0]}, ${args[1] ?? "undefined"}, ${args[2] ?? "undefined"}, ${scope.kind === "module" ? "$g" : "$G"}, ${callerLocals}, $B${args[3] !== undefined ? `, ${args[3]}` : e.future && fn === "R.execIn" ? ", undefined" : ""}${e.future ? `, ${e.future}` : ""}))`;
  }

  // `tuple(x for ...)`, `sum(...)`, `any(...)` etc. on the builtin: run the
  // generator expression as an eager loop (they consume it entirely or stop
  // at the first decisive item), guarded on the name still being the builtin.
  consumingCall(e: Extract<A.Expr, { k: "Call" }>): string | null {
    const f = e.func;
    if (f.k !== "Name" || e.args.length !== 1 || e.keywords.length !== 0 || e.args[0].k !== "Comp" || e.args[0].kind !== "gen") return null;
    const kinds: Record<string, string> = { tuple: "tuple", list: "list", set: "set", frozenset: "frozenset", sum: "sum", any: "any", all: "all", sorted: "list", min: "list", max: "list" };
    const kind = kinds[f.id];
    if (kind === undefined || resolve(this.fn.scope, f.id).kind !== "global" || this.moduleBinds(f.id)) return null;
    const comp = e.args[0];
    if (hasEagerCall(comp)) return null;
    const fn = this.temp();
    const fast = this.comprehension(comp, kind);
    const slow = this.comprehension(comp);
    const wrap: Record<string, string> = { tuple: `tuple(${fast})`, list: fast, set: fast, frozenset: `R.newSet(${fast}, true)`, sum: fast, any: fast, all: fast, sorted: `${fn}(${fast})`, min: `${fn}(${fast})`, max: `${fn}(${fast})` };
    return `((${fn} = ${this.load(f.id)}) === R.originalBuiltins${prop(f.id)} ? ${wrap[f.id]} : callObj(${fn}, [${slow}]))`;
  }

  // `S.join(x for ...)`: CPython's str.join first makes its argument a list
  // (PySequence_Fast), so on an exact str (a JS string: str's methods can't be
  // replaced, and a subclass is an object) the generator expression runs as an
  // eager list comprehension and join gets the list. Anything else gets the
  // generator, as before. The receiver is evaluated first in both, then the
  // first iterable; the method lookup on a str has no effect to reorder.
  joinCall(e: Extract<A.Expr, { k: "Call" }>): string | null {
    const f = e.func;
    if (f.k !== "Attribute" || f.attr !== "join" || e.args.length !== 1 || e.keywords.length !== 0 || e.args[0].k !== "Comp" || e.args[0].kind !== "gen") return null;
    const comp = e.args[0];
    if (hasEagerCall(comp)) return null;
    const s = this.site("siteCall", "join", 1);
    const t = this.temp();
    return `((${t} = ${this.attrBase(f.value)}), typeof ${t} === "string" ? ${s}(${t}, ${this.comprehension(comp, "list")}) : ${s}(${t}, ${this.comprehension(comp)}))`;
  }

  // super(), with no arguments, naming the builtin
  isZeroArgSuper(e: A.Expr): boolean {
    if (e.k !== "Call" || e.func.k !== "Name" || e.func.id !== "super" || e.args.length !== 0 || e.keywords.length !== 0) return false;
    const r = resolve(this.fn.scope, "super");
    return (r.kind === "global" || (r.kind === "class" && !this.fn.scope.bound.has("super") && r.outer.kind === "global")) && !this.moduleBinds("super");
  }

  // The object of an attribute load or method call: super().x is CPython's
  // LOAD_SUPER_ATTR, which loads __class__ and the first argument as
  // variables (their NameError and UnboundLocalError) before super's checks.
  attrBase(v: A.Expr): string {
    return this.isZeroArgSuper(v) ? this.zeroArgSuper(true) : this.ex(v);
  }

  // (in code written in Sage, sage.all's sqrt is the function's form for it, as the bare name's: R.sageOwner)
  attrOwner(e: Extract<A.Expr, { k: "Attribute" }>): string {
    return e.sage ? `R.sageOwner(${this.attrBase(e.value)}, ${q(e.attr)})` : this.attrBase(e.value);
  }

  // super() with no arguments, as CPython's super_init_without_args: the
  // code's first argument (none: "no arguments"; deleted: "arg[0] deleted")
  // and its free __class__ (none: "cell not found"), the class's cell or a
  // variable of a function between.  As an attribute's object (attrForm),
  // when there is a __class__, CPython loads the two as variables first.
  zeroArgSuper(attrForm: boolean): string {
    if (this.fn.scope.kind === "class" || this.fn.scope.kind === "module") return "superNoArgs()";
    // (naming super gives the class its cell even where the call then fails)
    const r = resolve(this.fn.scope, "__class__");
    if (r.kind === "classcell" || r.kind === "free") this.useClass(r.kind === "free" ? r.scope : null);
    if (r.kind === "classcell") this.cellOf(r.scope);
    const fp = this.fn.firstParam;
    if (fp === null) return "superNoArgs()";
    if (attrForm && (r.kind === "classcell" || r.kind === "free")) {
      const obj = fp === ".0" ? "$it0" : this.load(fp);
      return `superAttr(${this.loadRes(r, "__class__")}, ${obj})`;
    }
    const obj = fp === ".0" ? "$it0" : js(fp);
    const cell = r.kind === "classcell" ? this.cellOf(r.scope) : r.kind === "free" ? `newCell(${js("__class__")})` : "null";
    return `superOf(${cell}, ${obj})`;
  }

  // ------------------------------------------------------------ comprehensions

  comprehension(e: Extract<A.Expr, { k: "Comp" }>, eager: string | null = null): string {
    const scope = this.fn.scope.child(e);
    const first = `iter(${this.ex(e.generators[0].iter)})`;
    const saved = this.fn;
    this.fn = new Fn(scope, saved, "", e.kind === "gen" ? ".0" : saved.firstParam);
    const its: string[] = [];
    let body: string;
    const r = "$r";
    const loops: string[] = [];
    const closes: string[] = [];
    e.generators.forEach((g, i) => {
      const it = i === 0 ? "$it0" : this.temp();
      its.push(it);
      const v = this.temp();
      const head = i === 0 ? "" : `${it} = iter(${this.ex(g.iter)}); `;
      const assign = this.assignCode(g.target, v);
      const conds = g.ifs.map((c) => `if (${this.bool(c)}) { `).join("");
      loops.push(`${head}for (let ${v} = ${it}.$next(); ${v} !== DONE; ${v} = ${it}.$next()) { ${this.intrCheck} ${assign} ${conds}`);
      closes.push("}".repeat(1 + g.ifs.length));
    });
    // The element is compiled after the targets, so the comprehension
    // variables count as assigned.
    if (eager === "tuple" || eager === "list" || eager === "frozenset") body = `${r}.push(${this.ex(e.elt)});`;
    // (the consumer's own step, the set's hash, the sum's add, any/all's truth, runs outside the generator in CPython:
    // $c marks it so that a StopIteration from it is not PEP 479's; the element itself is the generator's)
    else if (eager === "set") body = `$v = ${this.ex(e.elt)}; $c = 1; setAdd(${r}, $v); $c = 0;`;
    else if (eager === "sum") body = `$v = ${this.ex(e.elt)}; $c = 1; ${r}.push($v); $c = 0;`; // (R.sumAcc: the builtin's own total, item by item)
    // (any/all over an element whose truth test is a plain truth(elt): that test is the consumer's own step; an
    // element that is a not, an and/or or an is/in test keeps its boolean-context compile, whose jumps are CPython's,
    // so a short-circuited operand's __bool__ runs once, and its truth tests are the generator's)
    else if ((eager === "any" || eager === "all") && this.plainTruth(e.elt)) {
      body = eager === "any" ? `$v = ${this.ex(e.elt)}; $c = 1; if (truth($v)) return true; $c = 0;` : `$v = ${this.ex(e.elt)}; $c = 1; if (!truth($v)) return false; $c = 0;`;
    } else if (eager === "any") body = `if (${this.bool(e.elt)}) return true;`;
    else if (eager === "all") body = `if (!${this.bool(e.elt)}) return false;`;
    else if (e.kind === "gen") body = `yield ${this.ex(e.elt)};`;
    else if (e.kind === "list") body = `${r}.push(${this.ex(e.elt)});`;
    else if (e.kind === "set") body = `setAdd(${r}, ${this.ex(e.elt)});`;
    else body = `dictSet(${r}, ${this.ex(e.elt)}, ${this.ex(e.value!)});`;
    const locals = [...scope.bound].filter((n) => resolve(scope, n).kind === "local").map(js);
    const decls = [...locals, ...this.fn.temps].filter((x) => x !== "$it0");
    if (eager !== null) {
      const init: Record<string, string> = { tuple: "[]", list: "[]", set: "newSet()", frozenset: "[]", sum: "R.sumAcc(0)", any: "", all: "" };
      const fin: Record<string, string> = { tuple: `return ${r};`, list: `return ${r};`, set: `return ${r};`, frozenset: `return ${r};`, sum: `return ${r}.total();`, any: "return false;", all: "return true;" };
      const start = init[eager] ? `let ${r} = ${init[eager]}; ` : "";
      const decls2 = [...locals, ...this.fn.temps].filter((x) => x !== "$it0");
      const inner2 = `${decls2.length ? `let ${decls2.join(", ")}; ` : ""}${start}${loops.join(" ")} ${body} ${closes.reverse().join(" ")} ${fin[eager]}`;
      this.fn = saved;
      // (PEP 479: a StopIteration from the element, a condition or an inner iterable leaves the generator
      // expression as RuntimeError, as it would leave the generator it stands for; the first iterable is
      // evaluated outside, as CPython's is)
      return `(function $genexpr$$($it0) { let $c = 0, $v; try { ${inner2} } catch ($e) { throw $c ? $e : R.genStopped($e); } })(${first})`;
    }
    const inner = `${decls.length ? `let ${decls.join(", ")}; ` : ""}${e.kind === "gen" ? "" : `const ${r} = ${e.kind === "list" ? "[]" : e.kind === "set" ? "newSet()" : "newDict()"}; `}${loops.join(" ")} ${body} ${closes.reverse().join(" ")}${e.kind === "gen" ? "" : ` return ${r};`}`;
    this.fn = saved;
    // (compiler-only names: a leading $ no Python identifier can give, so
    // frames tell these apart from a def of the same name: sys._getframe)
    if (e.kind === "gen") return `(function* $genexpr$$($it0) { ${inner} })(${first})`;
    return `(function $${e.kind}comp$$($it0) { ${inner} })(${first})`;
  }

  // An assignment's value, evaluated before its target's container and index
  // or object, as Python does (`a[f()] = g()` calls g first): kept in a
  // temporary unless it is a constant (even loading a name can raise, and
  // its error comes before the target's: REACT-156C-3).
  valueFirst(t: A.Expr, value: A.Expr): string {
    const v = this.ex(value);
    if (t.k !== "Subscript" && t.k !== "Attribute") return v;
    if (value.k === "Const") return v;
    const tmp = this.temp();
    this.w(`${tmp} = ${v};`);
    return tmp;
  }

  // Code (one line) assigning `value` (a JS expression) to a target.
  assignCode(t: A.Expr, value: string): string {
    switch (t.k) {
      case "Name":
        return this.storeName(t.id, value);
      case "Attribute":
        return `${this.site("siteSet", t.attr)}(${this.ex(t.value)}, ${value});`;
      case "Subscript":
        return `setitem(${this.ex(t.value)}, ${this.ex(t.index)}, ${value});`;
      case "Tuple":
      case "List": {
        const star = t.elts.findIndex((x) => x.k === "Starred");
        const u = this.temp();
        let code: string;
        if (star < 0) code = `${u} = unpack(${value}, ${t.elts.length});`;
        else {
          if (t.elts.filter((x) => x.k === "Starred").length > 1) this.fail("multiple starred expressions in assignment", t.line);
          code = `${u} = unpackEx(${value}, ${star}, ${t.elts.length - star - 1});`;
        }
        t.elts.forEach((x, i) => {
          const target = x.k === "Starred" ? x.value : x;
          code += " " + this.assignCode(target, `${u}[${i}]`);
        });
        return code;
      }
      case "Starred":
        this.fail("starred assignment target must be in a list or tuple", t.line);
      default:
        this.fail(`cannot assign to ${t.k === "Call" ? "function call" : "expression"}`, t.line);
    }
  }

  // ------------------------------------------------------------ functions

  // [JS parameter list, prologue lines, defaults expr, kwdefaults expr, signature]
  params(p: A.Params, selfName: string): [string, string[], string, string, string] {
    const names = p.args.map((a) => a.name);
    const simple = p.vararg === null && p.kwarg === null && p.kwonly.length === 0;
    const jsParams = [...names.map(js)];
    if (p.vararg) jsParams.push(js(p.vararg));
    jsParams.push(...p.kwonly.map((a) => js(a.name)));
    if (p.kwarg) jsParams.push(js(p.kwarg));
    const pro: string[] = [];
    if (simple) pro.push(`if (arguments.length > ${names.length}) tooManyArgs(${selfName}, arguments.length);`);
    names.forEach((n, i) => pro.push(`if (${js(n)} === undefined) ${js(n)} = dflt(${selfName}, ${i}, ${names.length}, ${q(n)});`));
    for (const a of p.kwonly) pro.push(`if (${js(a.name)} === undefined) ${js(a.name)} = kwdflt(${selfName}, ${q(a.name)});`);
    const defs = p.args.filter((a) => a.default !== null);
    const defaults = defs.length ? `[${defs.map((a) => this.ex(a.default!)).join(", ")}]` : "null";
    const kwd = p.kwonly.filter((a) => a.default !== null);
    const kwdefaults = kwd.length ? `dictOf(${kwd.map((a) => `${q(a.name)}, ${this.ex(a.default!)}`).join(", ")})` : "null";
    const sig = `{args: ${JSON.stringify(names)}, posonly: ${p.posonly}, vararg: ${p.vararg === null ? "null" : q(p.vararg)}, kwonly: ${JSON.stringify(p.kwonly.map((a) => a.name))}, kwarg: ${p.kwarg === null ? "null" : q(p.kwarg)}}`;
    return [jsParams.join(", "), pro, defaults, kwdefaults, this.hoist(sig)];
  }

  lambda(e: Extract<A.Expr, { k: "Lambda" }>): string {
    const scope = this.fn.scope.child(e);
    const live = !scope.isGenerator && namesStack(e.body);
    const self = "lambda$$" + (live ? LIVE_MARK : "");
    const [ps, pro, defaults, kwdefaults, sig] = this.params(e.args, self);
    const saved = this.fn;
    this.fn = new Fn(scope, saved, self, e.args.args.length ? e.args.args[0].name : null);
    for (const n of [...e.args.args, ...e.args.kwonly]) this.fn.assigned.add(n.name);
    if (e.args.vararg) this.fn.assigned.add(e.args.vararg);
    if (e.args.kwarg) this.fn.assigned.add(e.args.kwarg);
    const body = this.ex(e.body);
    const locals = [...scope.bound].filter((n) => !this.isParam(e.args, n) && resolve(scope, n).kind === "local").map(js);
    const decls = [...locals, ...this.fn.temps];
    const star = scope.isGenerator ? "*" : "";
    const usesClass = this.fn.usesClass;
    this.fn = saved;
    // (its class cell, as a def's: sys._sagebrush_class_cell)
    const cell = usesClass ? this.classCellOf(scope) : null;
    const code = this.lambdaCode(star, self, ps, pro, decls, live, body, scope, defaults, kwdefaults, sig);
    const f = this.future ? `R.withCoFlags(${code}, ${this.future})` : code;
    return cell !== null ? `withClassCell(${f}, ${cell})` : f;
  }
  lambdaCode(star: string, self: string, ps: string, pro: string[], decls: string[], live: boolean, body: string, scope: Scope, defaults: string, kwdefaults: string, sig: string): string {
    return `defn(function${star} ${self}(${ps}) { ${pro.join(" ")} ${decls.length ? `let ${decls.join(", ")}; ` : ""}${live ? `const $live = R.frameEnter(); try { return ${body}; } finally { R.frameLeave($live); }` : `return ${body};`} }, "<lambda>", ${q(scope.qualname)}, $G.__name__, ${defaults}, ${kwdefaults}, ${sig}, null, $g)`;
  }

  isParam(p: A.Params, n: string): boolean {
    return p.args.some((a) => a.name === n) || p.kwonly.some((a) => a.name === n) || p.vararg === n || p.kwarg === n;
  }

  // ------------------------------------------------------------ statements

  block(body: A.Stmt[]) {
    this.indent++;
    for (const st of body) this.stmt(st);
    this.indent--;
  }

  // Compile `body` under each branch's own copy of the definitely-assigned
  // set and keep the intersection.
  branches(...bodies: (() => void)[]) {
    const before = new Set(this.fn.assigned);
    let result: Set<string> | undefined;
    for (const b of bodies) {
      this.fn.assigned = new Set(before);
      b();
      const cur: Set<string> = this.fn.assigned;
      result = result === undefined ? cur : new Set([...result].filter((x: string) => cur.has(x)));
    }
    this.fn.assigned = result ?? before;
  }

  stmt(st: A.Stmt) {
    const fn = this.fn;
    const depth = fn.inUse.length;
    this.stmtInner(st);
    // Release this statement's temporaries (most recent first, so nested
    // allocations come back in a stable order).
    while (fn.inUse.length > depth) fn.free.push(fn.inUse.pop()!);
  }

  stmtInner(st: A.Stmt) {
    this.line = st.line;
    switch (st.k) {
      case "Expr": {
        if (st.value.k === "Const") return;
        if (this.fileOnceStmt(st.value, null)) return;
        // (a cell's last expression, displayed: its value through the hook)
        const v = st.value;
        if (v.k === "Call" && v.func.k === "Name" && (v.func.id === "__pyjs_displayhook__" || v.func.id === "__pyjs_sage_displayhook__") && v.args.length === 1 && v.keywords.length === 0) {
          const hook = v.func.id;
          if (this.fileOnceStmt(v.args[0], (r) => {
            const h = this.temp();
            this.w(`${h} = ${this.load(hook)}; typeof ${h} === "function" ? ${h}(${r}) : callObj(${h}, [${r}]);`);
          })) return;
        }
        return this.w(`${this.ex(st.value)};`);
      }
      case "Assign": {
        if (st.targets.length === 1 && st.targets[0].k === "Tuple" && st.value.k === "Tuple" && st.targets[0].elts.length === st.value.elts.length && ![...st.targets[0].elts, ...st.value.elts].some((x) => x.k === "Starred")) {
          // a, b = b, a: evaluate every right-hand side first.
          const ts = st.value.elts.map((v) => {
            const t = this.temp();
            this.w(`${t} = ${this.ex(v)};`);
            return t;
          });
          st.targets[0].elts.forEach((t, i) => this.w(this.assignCode(t, ts[i])));
          return;
        }
        if (st.targets.length === 1 && this.fileOnceStmt(st.value, (r) => this.w(this.assignCode(st.targets[0], r)))) return;
        if (st.targets.length === 1) return this.w(this.assignCode(st.targets[0], this.valueFirst(st.targets[0], st.value)));
        const v = this.ex(st.value);
        const t = this.temp();
        this.w(`${t} = ${v};`);
        for (const target of st.targets) this.w(this.assignCode(target, t));
        return;
      }
      case "AugAssign":
        return this.augAssign(st);
      case "AnnAssign":
        if (st.value !== null) this.w(this.assignCode(st.target, this.valueFirst(st.target, st.value)));
        // (an annotated name of a module or class body: marked executed, its
        // annotation in the __annotate__ only then)
        if (this.fn.annots?.index.has(st)) this.w(this.fn.annots.mark(this.fn.annots.index.get(st)!));
        // (alone, one of an attribute or an item evaluates the object and the
        // index, and fetches and stores nothing: REACT-44C5-3)
        else if (st.target.k === "Attribute") this.w(`void (${this.ex(st.target.value)});`);
        else if (st.target.k === "Subscript") {
          this.w(`void (${this.ex(st.target.value)});`);
          this.w(`void (${this.ex(st.target.index)});`);
        }
        return;
      case "Return":
        if (this.fn.scope.kind !== "function") this.fail("'return' outside function");
        if (st.value !== null && this.fileOnceStmt(st.value, (r) => this.w(`return ${r};`))) return;
        return this.w(`return ${st.value === null ? "null" : this.ex(st.value)};`);
      case "If": {
        this.w(`if (${this.bool(st.test)}) {`);
        this.branches(
          () => this.block(st.body),
          () => {
            if (st.orelse.length) {
              this.w("} else {");
              this.block(st.orelse);
            }
          }
        );
        return this.w("}");
      }
      case "While":
        return this.loop(st.orelse, () => {
          this.w(`while (${this.bool(st.test)}) {`);
          this.w(`${PAD}${this.intrCheck}`);
          this.block(st.body);
          this.w("}");
        });
      case "For":
        if (this.isRangeCall(st.iter)) return this.rangeFor(st);
        return this.loop(st.orelse, () => {
          const it = this.temp();
          const v = this.temp();
          this.w(`${it} = iter(${this.ex(st.iter)});`);
          this.w(`for (let ${v} = ${it}.$next(); ${v} !== DONE; ${v} = ${it}.$next()) {`);
          this.indent++;
          this.w(this.intrCheck);
          this.w(this.assignCode(st.target, v));
          this.indent--;
          this.block(st.body);
          this.w("}");
        });
      case "Break": {
        const l = this.fn.loops[this.fn.loops.length - 1];
        if (l === undefined) this.fail("'break' outside loop");
        return this.w(l.label === null ? "break;" : `break ${l.label};`);
      }
      case "Continue":
        if (!this.fn.loops.length) this.fail("'continue' not properly in loop");
        return this.w("continue;");
      case "Pass":
        return;
      case "FunctionDef":
        return this.funcDef(st);
      case "ClassDef":
        return this.classDef(st);
      case "TypeAlias":
        return this.typeAlias(st);
      case "Import":
        for (const a of st.names) {
          if (a.asname !== null) this.w(this.storeName(a.asname, `importAs(${q(a.name)}, $g, $B)`));
          else this.w(this.storeName(a.name.split(".")[0], `importTop(${q(a.name)}, $g, $B)`));
        }
        return;
      case "ImportFrom": {
        const m = this.temp();
        this.w(`${m} = importFromStmt(${q(st.module)}, [${st.names.map((a) => q(a.name)).join(", ")}], ${st.level}, $g, $B);`);
        for (const a of st.names) {
          if (a.name === "*") {
            if (this.fn.scope.kind !== "module") this.fail("import * only allowed at module level");
            this.w(`importStar(${m}, $g);`);
          } else this.w(this.storeName(a.asname ?? a.name, a.sage ? `R.sageForm(importFrom(${m}, ${q(a.name)}))` : `importFrom(${m}, ${q(a.name)})`));
        }
        return;
      }
      case "Global":
      case "Nonlocal":
        return;
      case "Raise": {
        // (the exception being handled, which in a finally run for one is
        // that one, not the enclosing except clause's)
        if (st.exc === null) return this.w("throw reraise();");
        const cause = st.cause === null ? "" : `, ${this.ex(st.cause)}`;
        return this.w(`throw raiseExc(${this.ex(st.exc)}${cause});`);
      }
      case "Try":
        return this.tryStmt(st);
      case "With":
        return this.withStmt(st, 0);
      case "Assert": {
        if (st.dropped) return;
        const msg = st.msg === null ? "" : this.ex(st.msg);
        return this.w(`if (!${this.bool(st.test)}) throw raiseExc(T.AssertionError(${msg}));`);
      }
      case "Delete":
        for (const t of st.targets) this.del(t);
        return;
    }
  }

  isRangeCall(e: A.Expr): e is Extract<A.Expr, { k: "Call" }> {
    return e.k === "Call" && e.func.k === "Name" && e.func.id === "range" && e.keywords.length === 0 && e.args.length >= 1 && e.args.length <= 3 && !e.args.some((a) => a.k === "Starred") && resolve(this.fn.scope, "range").kind === "global" && !this.moduleBinds("range");
  }

  // `for x in range(...)`: count in JS numbers while `range` is the builtin
  // and the arguments are small ints; otherwise iterate the range object.
  // One loop body serves both paths.
  rangeFor(st: Extract<A.Stmt, { k: "For" }>) {
    const call = st.iter as Extract<A.Expr, { k: "Call" }>;
    this.loop(st.orelse, () => {
      const f = this.temp(), it = this.temp(), i = this.temp(), end = this.temp(), step = this.temp(), v = this.temp();
      const args = call.args.map((a) => {
        const t = this.temp();
        this.w(`${t} = ${this.ex(a)};`);
        return t;
      });
      this.w(`${f} = ${this.load("range")};`);
      const [start, stop, stp] = args.length === 1 ? ["0", args[0], "1"] : args.length === 2 ? [args[0], args[1], "1"] : args;
      const ints = args.map((a) => `typeof ${a} === "number" && Number.isInteger(${a})`).join(" && ");
      this.w(`if (${f} === R.originalBuiltins.range && ${ints}${args.length === 3 ? ` && ${stp} !== 0` : ""}) { ${i} = ${start}; ${end} = ${stop}; ${step} = ${stp}; ${it} = null; }`);
      this.w(`else ${it} = iter(callObj(${f}, [${args.join(", ")}]));`);
      this.w(`for (;;) {`);
      this.indent++;
      if (args.length === 3) this.w(`if (${it} === null) { if (${step} > 0 ? ${i} >= ${end} : ${i} <= ${end}) break; ${v} = ${i}; ${i} += ${step}; }`);
      else this.w(`if (${it} === null) { if (${i} >= ${end}) break; ${v} = ${i}++; }`);
      this.w(`else { ${v} = ${it}.$next(); if (${v} === DONE) break; }`);
      this.w(this.intrCheck);
      this.w(this.assignCode(st.target, v));
      this.indent--;
      this.block(st.body);
      this.w("}");
    });
  }

  del(t: A.Expr) {
    switch (t.k) {
      case "Name": {
        const r = resolve(this.fn.scope, t.id);
        if (r.kind === "global") {
          const ns = this.gns(t.id);
          return this.w(`R.delName(${ns}, ${q(t.id)});`);
        }
        if (r.kind === "class") return this.w(`if (!$ns.delete(${q(t.id)})) R.unboundName(${q(t.id)});`);
        if (r.kind === "classcell") {
          this.useClass();
          return this.w(`classCellGet(${this.cellOf(r.scope)}); ${this.cellOf(r.scope)}.v = undefined;`);
        }
        // (the cell itself checked, not the class namespace a nonlocal read looks in first: del x twice is NameError)
        this.w(`${this.load(t.id, true)}; ${js(t.id)} = undefined;`);
        return;
      }
      case "Attribute":
        return this.w(`delattr(${this.ex(t.value)}, ${q(t.attr)});`);
      case "Subscript":
        return this.w(`delitem(${this.ex(t.value)}, ${this.ex(t.index)});`);
      case "Tuple":
      case "List":
        return t.elts.forEach((x) => this.del(x));
      default:
        this.fail("cannot delete expression");
    }
  }

  augAssign(st: Extract<A.Stmt, { k: "AugAssign" }>) {
    const op = (st.sage && SAGE_NP.has(BIN[st.op]) ? "s" : "") + "i" + BIN[st.op], side = st.sage ? `, ${st.sage}` : "";
    const t = st.target;
    if (t.k === "Name") return this.w(this.storeName(t.id, `${op}(${this.load(t.id, false, t.alt)}, ${this.ex(st.value)}${side})`));
    if (t.k === "Attribute") {
      const o = this.temp();
      this.w(`${o} = ${this.ex(t.value)};`);
      return this.w(`${this.site("siteSet", t.attr)}(${o}, ${op}(${this.site("siteGet", t.attr)}(${o}), ${this.ex(st.value)}${side}));`);
    }
    if (t.k === "Subscript") {
      const o = this.temp(), k = this.temp();
      this.w(`${o} = ${this.ex(t.value)}; ${k} = ${this.ex(t.index)};`);
      return this.w(`setitem(${o}, ${k}, ${op}(getitem(${o}, ${k}), ${this.ex(st.value)}${side}));`);
    }
    this.fail("illegal expression for augmented assignment");
  }

  // A loop with an optional else clause; `break` must skip the else.
  loop(orelse: A.Stmt[], body: () => void) {
    const label = orelse.length ? "L" + ++this.counter : null;
    if (label !== null) {
      this.w(`${label}: {`);
      this.indent++;
    }
    this.fn.loops.push({ label });
    const before = new Set(this.fn.assigned);
    body();
    this.fn.assigned = before;
    this.fn.loops.pop();
    if (label !== null) {
      // (a break goes past the else)
      this.fn.assigned = new Set(before);
      for (const s of orelse) this.stmt(s);
      this.fn.assigned = before;
      this.indent--;
      this.w("}");
    }
  }

  // Run `body` with a fresh Fn for a nested scope; returns its lines and
  // declarations.
  nested(scope: Scope, selfName: string, firstParam: string | null, assigned: string[], body: () => void): { lines: Line[]; decls: string[]; usesClass: boolean } {
    const saved = this.fn, savedIndent = this.indent;
    this.fn = new Fn(scope, saved, selfName, firstParam);
    for (const a of assigned) this.fn.assigned.add(a);
    this.indent = 1;
    body();
    const lines = this.fn.buf;
    const decls = this.fn.temps;
    const usesClass = this.fn.usesClass;
    this.fn = saved;
    this.indent = savedIndent;
    return { lines, decls, usesClass };
  }
  // (a read or write of __class__, or super(), in the function being compiled: it and the functions around it, up to
  // the class or module, use __class__)
  // (a __class__ a function binds: the functions inside it only, the free variable's; the binding function's is its
  // own cell, CPython's co_cellvars, no closure of its)
  useClass(binder: Scope | null = null) {
    for (let f: Fn | null = this.fn; f !== null && f.scope !== binder && f.scope.kind !== "class" && f.scope.kind !== "module"; f = f.parent) f.usesClass = true;
  }
  // (the class cell a function made here reads, recorded on it: its class's, or for a __class__ an enclosing function
  // binds, a cell over that variable)
  classCellOf(scope: Scope): string | null {
    const cc = resolve(scope, "__class__");
    if (cc.kind === "classcell") return this.cellOf(cc.scope);
    if (cc.kind === "free") {
      // (one cell over the variable, made once in the frame that binds it: each function inside reads the same)
      let f: Fn | null = this.fn;
      while (f !== null && f.scope !== cc.scope) f = f.parent;
      if (f !== null && !f.temps.includes("$ccv")) f.temps.push("$ccv");
      return `($ccv ??= varCell(() => ${js("__class__")}, (v) => (${js("__class__")} = v)))`;
    }
    return null;
  }

  // Splice compiled lines of a nested function into the current buffer.
  splice(lines: Line[]) {
    const pad = PAD.repeat(this.indent);
    for (const l of lines) this.fn.buf.push({ text: pad + l.text, py: l.py });
  }

  decorate(decorators: A.Expr[], value: string): string {
    // Decorator expressions are evaluated first, then applied innermost first.
    let code = value;
    for (let i = decorators.length - 1; i >= 0; i--) {
      code = `callObj(${decorators[i]}, [${code}])`;
    }
    return code;
  }

  evalDecorators(decorators: A.Expr[]): A.Expr[] {
    return decorators.map((d) => {
      const t = this.temp();
      this.w(`${t} = ${this.ex(d)};`);
      return { k: "Name", line: d.line, id: t } as A.Expr;
    });
  }

  funcDef(st: Extract<A.Stmt, { k: "FunctionDef" }>) {
    const decs = this.evalDecorators(st.decorators).map((d) => (d as any).id as string);
    // (a generic's defaults evaluated here, first, then its function made in
    // its type parameters' scope, which sets its __type_params__, as CPython's)
    let f: string;
    if (st.typeParams) {
      const self = fnSelf(this.fn.scope.child(st.typeParams).child(st), st);
      const [ps, pro, defaults, kwdefaults, sig] = this.params(st.args, self);
      const d = this.temp(), k = this.temp();
      this.w(`${d} = ${defaults}; ${k} = ${kwdefaults};`);
      f = this.typeParamsScope(st.typeParams, (tps) => {
        const g = this.funcValue(st, [ps, pro, d, k, sig]);
        this.w(`R.$i.set_type_params(${g}, ${tps});`);
        return g;
      });
    } else f = this.funcValue(st, this.params(st.args, fnSelf(this.fn.scope.child(st), st)));
    this.w(this.storeName(st.name, decs.reduceRight((acc, d) => `callObj(${d}, [${acc}])`, f)));
  }

  // A def's function, made (its parameters' code as this.params gives it):
  // the temp holding it
  funcValue(st: Extract<A.Stmt, { k: "FunctionDef" }>, [ps, pro, defaults, kwdefaults, sig]: [string, string[], string, string, string]): string {
    const scope = this.fn.scope.child(st);
    const live = isLive(scope, st);
    const self = fnSelf(scope, st);
    const p = st.args;
    const params = [...p.args.map((a) => a.name), ...p.kwonly.map((a) => a.name), ...(p.vararg ? [p.vararg] : []), ...(p.kwarg ? [p.kwarg] : [])];
    let doc = "null";
    let body = st.body;
    if (body[0]?.k === "Expr" && body[0].value.k === "Const" && body[0].value.value.t === "str") doc = q(cleanDoc(body[0].value.value.v));
    const { lines, decls, usesClass } = this.nested(scope, self, p.args.length ? p.args[0].name : null, params, () => {
      for (const s of body) this.stmt(s);
      this.w("return null;");
    });
    this.line = st.line;
    const locals = [...scope.bound].filter((n) => !params.includes(n) && resolve(scope, n).kind === "local").map(js);
    const star = scope.isGenerator ? "*" : "";
    const f = this.temp();
    this.w(`${f} = defn(${scope.isAsync ? "markCoro(" : ""}function${star} ${self}(${ps}) {`);
    this.indent++;
    for (const l of pro) this.w(l);
    if (locals.length + decls.length) this.w(`let ${[...locals, ...decls].join(", ")};`);
    if (live) this.w("const $live = R.frameEnter(); try {");
    const hot = this.auto && !live && scope.qualname === st.name && worthWatching(st);
    if (hot) this.w(`const $h = ${self}.$hot, $t = $h !== undefined && $h.on ? $h.enter([${p.args.map((a) => js(a.name)).join(", ")}]) : null; if ($t !== null && $t !== true) return $t.value; try {`);
    this.indent--;
    this.splice(lines);
    this.line = st.line;
    if (live) this.w("} finally { R.frameLeave($live); }");
    if (hot) this.w("} finally { if ($t === true) $h.leave(); }");
    this.w(`}${scope.isAsync ? ")" : ""}, ${q(st.name)}, ${q(scope.qualname)}, $G.__name__, ${defaults}, ${kwdefaults}, ${sig}, ${doc}, $g);`);
    this.w(`${f}.$line = ${st.line};`);
    if (this.future) this.w(`${f}.$coFlags |= ${this.future};`);
    if (this.stamped && scope.qualname === st.name) this.w(`${f}.$src = $S;`);
    if (hot) this.w(`R.hot(${f});`);
    // (the class cell its body, or a function in it, reads for __class__ or super(): CPython's free __class__, which
    // dataclasses' slots=True points at the class it makes again; sys._sagebrush_class_cell)
    const cell = usesClass ? this.classCellOf(scope) : null;
    if (cell !== null) this.w(`${f}.$classCell = ${cell};`);
    if (st.annotations?.length) this.w(`${f}.$annotate = ${this.annotateFn(this.fn.scope.child(st.annotations), st.annotations.map(([key, expr]) => ({ key, expr, gate: null })), scope.qualname)};`);
    return f;
  }

  classDef(st: Extract<A.Stmt, { k: "ClassDef" }>) {
    const decs = this.evalDecorators(st.decorators).map((d) => (d as any).id as string);
    // (a generic's class made in its type parameters' scope, as CPython's:
    // Generic[*its parameters] its last base, its namespace's
    // __type_params__ their tuple)
    const c = st.typeParams ? this.typeParamsScope(st.typeParams, (tps) => this.classValue(st, tps)) : this.classValue(st, null);
    this.w(this.storeName(st.name, decs.reduceRight((acc, d) => `callObj(${d}, [${acc}])`, c)));
  }

  // A class statement's class, made (tps: a generic's type parameters'
  // tuple, a JS expression): the temp holding it
  classValue(st: Extract<A.Stmt, { k: "ClassDef" }>, tps: string | null): string {
    const scope = this.fn.scope.child(st);
    // (the builtins' __build_class__ first, CPython's LOAD_BUILD_CLASS,
    // before the bases and the body; a generic's base Generic[...] then)
    const bc = this.temp();
    this.w(`${bc} = R.buildClassOf($B);`);
    const gb = tps !== null ? this.temp() : null;
    if (gb !== null) this.w(`${gb} = R.$i.subscript_generic(${tps});`);
    const bases = this.items(st.bases);
    const b = this.temp();
    this.w(`${b} = ${bases};`);
    if (gb !== null) this.w(`${b}.push(${gb});`);
    // (the keywords before the body, as __build_class__'s arguments: each in the order written, a ** mapping merged
    // as soon as it is evaluated, as a call's)
    const kn = this.temp(), kv = this.temp();
    this.w(`${kn} = []; ${kv} = [];`);
    const seenKw = new Set<string>();
    for (const k of st.keywords) {
      if (k.arg === null) continue;
      if (seenKw.has(k.arg)) this.fail(`keyword argument repeated: ${k.arg}`, st.line);
      seenKw.add(k.arg);
    }
    this.kwSteps(st.keywords, (i) => this.ex(st.keywords[i].value), kn, kv, bc, (step) => this.w(`${step};`));
    if (st.keywords.some((k) => k.arg === null)) this.w(`R.kwDone(${kn}, ${bc});`);
    const { lines, decls } = this.nested(scope, "", null, [], () => {
      const body = st.body;
      this.w(`$ns.set("__module__", R.classModuleIn($ns, $G, $B)); $ns.set("__qualname__", ${q(scope.qualname)}); $ns.set("__firstlineno__", ${st.line});`);
      if (tps !== null) this.w(`$ns.set("__type_params__", ${tps});`);
      if (body[0]?.k === "Expr" && body[0].value.k === "Const" && body[0].value.value.t === "str") this.w(`$ns.set("__doc__", ${q(cleanDoc(body[0].value.value.v))});`);
      // (a docstring compile()'s optimize dropped: None, as CPython's type sets it)
      if (st.nodoc) this.w(`$ns.set("__doc__", null);`);
      // (annotated names: those executed, in the body's own set, then its
      // __annotate__, the class's __annotate_func__, at the end)
      const index = annotatedIn(body);
      // (under `from __future__ import annotations`: __annotations__ made
      // first and each executed annotation's string stored in it, as
      // CPython's; no __annotate__)
      const future = [...index.keys()].some((s) => (s as any).stringized);
      const seen = index.size && !future ? this.classTemp("$ca") : "";
      if (future) {
        this.w(`if ($ns.get("__annotations__") === undefined) $ns.set("__annotations__", newDict());`);
        this.fn.annots = { index, mark: (i) => this.futureMark(index, i) };
      } else if (index.size) {
        this.w(`${seen} = new Set();`);
        this.fn.annots = { index, mark: (i) => `${seen}.add(${i});` };
      }
      for (const s of body) this.stmt(s);
      if (index.size && !future) {
        const entries = [...index].map(([s, i]) => ({ key: ((s as any).target as any).id as string, expr: (s as any).annotation as A.Expr, gate: `${seen}.has(${i})` }));
        this.w(`$ns.set("__annotate__", ${this.annotateFn(scope.annotScope!, entries)});`);
      }
    });
    this.line = st.line;
    // (the namespace prepared, and the class made from it, in the frame the
    // class statement runs in, as CPython's __build_class__: the body's own
    // frame has returned before the metaclass, __init_subclass__ or
    // __set_name__ run, so their tracebacks and sys._getframe don't show it)
    const ns = this.temp();
    this.w(`${ns} = R.classNamespace(${q(st.name)}, ${b}, ${kn}, ${kv}, ${bc});`);
    const c = this.temp();
    this.w(`${c} = (function ${js(st.name)}$($ns) {`);
    this.indent++;
    // the class cell, when its functions use __class__ or super()
    const cell = scope.cellName;
    const cdc = scope.classDictName;
    if (cell || cdc) this.w(`${cell ? `const ${cell} = newCell();` : ""}${cell && cdc ? " " : ""}${cdc ? `const ${cdc} = R.classDictCell($ns);` : ""}`);
    if (decls.length) this.w(`let ${decls.join(", ")};`);
    this.indent--;
    this.splice(lines);
    this.line = st.line;
    this.indent++;
    if (cell) this.w(`$ns.set("__classcell__", ${cell});`);
    if (scope.classDictName) this.w(`$ns.set("__classdictcell__", ${scope.classDictName});`);
    // (its cell, for classDef; none: undefined, as the function returns)
    if (cell) this.w(`return ${cell};`);
    this.indent--;
    this.w(`})(${ns});`);
    this.w(`${c} = classDef(${q(st.name)}, ${q(scope.qualname)}, $G.__name__, ${b}, ${ns}, ${kn}, ${kv}, ${c}, ${bc});`);
    return c;
  }

  tryStmt(st: Extract<A.Stmt, { k: "Try" }>) {
    const before = new Set(this.fn.assigned);
    const hasFinally = st.finalbody.length > 0;
    // (the exception passing through the finally, if any)
    const p = hasFinally ? this.temp() : null;
    if (p !== null) {
      this.w(`${p} = undefined;`);
      this.w("try {");
      this.indent++;
    }
    const ok = st.orelse.length ? this.temp() : null;
    let after = before; // what the whole body binds, for the else
    if (st.handlers.length) {
      if (ok !== null) this.w(`${ok} = false;`);
      this.w("try {");
      this.block(st.body);
      if (ok !== null) this.w(`${PAD}${ok} = true;`);
      after = this.fn.assigned;
      const e = this.temp();
      this.w(`} catch (${e}_) {`);
      this.indent++;
      this.w(`${e} = toPyExc(${e}_);`);
      // It is the exception being handled, for sys.exception() and
      // sys.exc_info(), while the clauses are matched and the chosen one runs.
      this.w(`excEnter(${e});`);
      // (whether a clause with a name has left it already, CORR-142-1)
      const left = st.handlers.some((h) => h.name !== null) ? this.temp() : null;
      if (left !== null) this.w(`${left} = false;`);
      this.w("try {");
      this.indent++;
      st.handlers.forEach((h, i) => {
        this.line = h.line;
        this.fn.assigned = new Set(before);
        if (h.type === null && i !== st.handlers.length - 1) this.fail("default 'except:' must be last", h.line);
        const cond = h.type === null ? "true" : `excMatch(${e}, ${this.ex(h.type)})`;
        this.w(`${i === 0 ? "" : "} else "}if (${cond}) {`);
        this.indent++;
        if (h.name !== null) this.w(this.storeName(h.name, e));
        // Exceptions raised while handling get this one as __context__ when
        // raised (raiseExc); this catches the runtime's own errors.
        const x = this.temp();
        if (h.name !== null) this.w(`${x} = undefined;`);
        this.w("try {");
        this.block(h.body);
        // (the name is cleared however the clause ends, CPython's
        // `name = None; del name`: after the exception stops being the one
        // handled when the clause ends or jumps out, before when it raises)
        const clear = h.name === null ? "" : ` finally { if (${x} === undefined) { excLeave(${e}); ${left} = true; } ${this.clearName(h.name)} }`;
        this.w(`} catch (${x}_) { ${x} = toPyExc(${x}_); if (${x} !== ${e} && ${x}.__context__ === undefined) ${x}.__context__ = ${e}; throw ${x}; }${clear}`);
        this.indent--;
      });
      this.w(`} else throw ${e};`);
      this.indent--;
      this.w(`} finally { ${left !== null ? `if (!${left}) ` : ""}excLeave(${e}); }`);
      this.indent--;
      this.w("}");
    } else {
      this.w("{");
      this.block(st.body);
      this.w("}");
    }
    if (ok !== null) {
      this.fn.assigned = after;
      this.w(`if (${ok}) {`);
      this.block(st.orelse);
      this.w("}");
    }
    this.fn.assigned = before;
    if (p !== null) {
      // An exception passing through is the one being handled while the
      // finally runs, and the __context__ of one the finally raises.
      const x = this.temp();
      this.indent--;
      this.w(`} catch (${p}_) { ${p} = toPyExc(${p}_); throw ${p}; } finally {`);
      this.indent++;
      this.w(`if (${p} !== undefined) excEnter(${p});`);
      this.w("try {");
      this.block(st.finalbody);
      this.w(`} catch (${x}_) { ${x} = toPyExc(${x}_); if (${p} !== undefined && ${x} !== ${p} && ${x}.__context__ === undefined) ${x}.__context__ = ${p}; throw ${x}; } finally { if (${p} !== undefined) excLeave(${p}); }`);
      this.indent--;
      this.w("}");
    }
  }

  withStmt(st: Extract<A.Stmt, { k: "With" }>, i: number) {
    if (i === st.items.length) return this.block(st.body);
    const item = st.items[i];
    const m = this.temp(), exit = this.temp(), v = this.temp(), ok = this.temp(), e = this.temp();
    this.w(`${m} = ${this.ex(item.context)}; ${exit} = withExit(${m}); ${v} = withEnter(${m}); ${ok} = true;`);
    const before = new Set(this.fn.assigned);
    this.w("try {");
    this.indent++;
    if (item.target !== null) this.w(this.assignCode(item.target, v));
    this.indent--;
    if (i + 1 < st.items.length) {
      this.indent++;
      this.withStmt(st, i + 1);
      this.indent--;
    } else this.block(st.body);
    this.fn.assigned = before; // (__exit__ can end the body's exception)
    // (the body's exception is the one being handled while __exit__ runs)
    const x = this.temp();
    this.w(`} catch (${e}_) { ${ok} = false; ${e} = toPyExc(${e}_); excEnter(${e}); try { if (!truth(${exit}(typeOf(${e}), ${e}, null))) throw ${e}; } catch (${x}_) { ${x} = toPyExc(${x}_); if (${x} !== ${e} && ${x}.__context__ === undefined) ${x}.__context__ = ${e}; throw ${x}; } finally { excLeave(${e}); } } finally { if (${ok}) ${exit}(null, null, null); }`);
  }

  // ------------------------------------------------------------ module

  module(body: A.Stmt[], evalMode = false, future = 0): Compiled {
    this.future = future;
    this.fn = new Fn(this.top, null, "$module$$", null);
    if (evalMode) {
      if (body.length !== 1 || body[0].k !== "Expr") this.fail("invalid syntax", body[0]?.line ?? 1);
      this.line = body[0].line;
      this.w(`return ${this.ex((body[0] as Extract<A.Stmt, { k: "Expr" }>).value)};`);
    } else {
      // (a module's annotated names, as CPython 3.14's: its __annotate__
      // first, and __conditional_annotations__, the indexes of those
      // executed, read when __annotate__ is called)
      const index = annotatedIn(body);
      if ([...index.keys()].some((s) => (s as any).stringized)) {
        this.w(`R.setupAnnotations($g);`);
        this.fn.annots = { index, mark: (i) => this.futureMark(index, i) };
      } else if (index.size) {
        const entries = [...index].map(([s, i]) => ({ key: ((s as any).target as any).id as string, expr: (s as any).annotation as A.Expr, gate: `R.annotIn($g.__conditional_annotations__, ${i})` }));
        this.w(`$g.__annotate__ = ${this.annotateFn(this.fn.scope.annotScope!, entries)};`);
        this.w(`$g.__conditional_annotations__ = newSet();`);
        this.fn.annots = { index, mark: (i) => `setAdd($g.__conditional_annotations__, ${i});` };
      }
      for (const s of body) this.stmt(s);
    }
    // (a module's code that names a stack function is marked live while it runs, as such a function's: namesStack)
    const live = namesStack(body);
    const head = [
      `(function $module$$${live ? LIVE_MARK : ""}($g, R${this.stamped ? ", $S" : ""}) {`,
      '"use strict";',
      `const {${this.poll === "portable" ? POLL_NAMES : DIRECT_NAMES}} = R;`,
      "const $G = R.realGlobals($g);",
      "const $GL = R.globalLoads($G);",
      "const $B = R.builtinsOf($G);",
      // (one function, so each global name's miss is a short call: the pre-compiled library's size)
      "const $N = (k) => R.builtinName($B, k, $G);",
      ...(this.usesM ? ["const $M = (k) => R.nameLoad($G, $B, k);"] : []),
      ...this.hoisted,
    ];
    if (this.fn.temps.length) head.push(`let ${this.fn.temps.join(", ")};`);
    if (live) head.push("const $live = R.frameEnter(); try {");
    const lineMap = [0, ...head.map(() => 0)];
    const out = [...head];
    for (const l of this.fn.buf) {
      out.push(l.text);
      lineMap.push(l.py);
    }
    if (live) {
      out.push("} finally { R.frameLeave($live); }");
      lineMap.push(0);
    }
    out.push("})");
    lineMap.push(0);
    return { code: out.join("\n"), lineMap, stamped: this.stamped, future };
  }

}

// A module's or class body's annotated names (`x: int`, a name not in
// parentheses), its own statements' and those of its compound statements,
// not of functions or classes in it: each with its index, in source order
function annotatedIn(body: A.Stmt[]): Map<A.Stmt, number> {
  const out = new Map<A.Stmt, number>();
  const walk = (ss: A.Stmt[]): void => {
    for (const s of ss) {
      switch (s.k) {
        case "AnnAssign":
          if (s.target.k === "Name" && s.simple) out.set(s, out.size);
          break;
        case "If":
        case "While":
        case "For":
          walk(s.body);
          walk(s.orelse);
          break;
        case "Try":
          walk(s.body);
          s.handlers.forEach((h) => walk(h.body));
          walk(s.orelse);
          walk(s.finalbody);
          break;
        case "With":
          walk(s.body);
          break;
      }
    }
  };
  walk(body);
  return out;
}

function* allScopes(s: Scope): Generator<Scope> {
  yield s;
  for (const c of s.children.values()) yield* allScopes(c);
}

// Ctrl-C: every loop iteration of compiled Python tests the interrupt flag
// (runtime/interrupt.ts), one load, atomic on shared memory in SpiderMonkey.
// (bits 0 and 4: Ctrl-C and the page's flush request; the word's other bits,
// a frame request or a persistent armed allowance, never take a loop to
// interrupted(); src/runtime/interrupt.ts)
const INTR_CHECK = "if (INTR[0] & 17) interrupted();";
const ATOMIC_CHECK = "if (Atomics.load(INTR, 0) & 17) interrupted();";
const POLL_CHECK = "if (POLL() & 17) interrupted();";

// Runtime helpers referenced by generated code.
const RUNTIME_NAMES = [
  "add", "sub", "mul", "truediv", "floordiv", "mod", "pow", "lshift", "rshift", "and", "or", "xor", "matmul",
  "iadd", "isub", "imul", "itruediv", "ifloordiv", "imod", "ipow", "ilshift", "irshift", "iand", "ior", "ixor", "imatmul",
  "addT", "subT", "mulT", "truedivT",
  "sagediv", "isagediv", "sagepow", "isagepow", "sageinvert",
  "sadd", "ssub", "smul", "sfloordiv", "smod", "slshift", "srshift", "sand", "sor", "sxor", "saddT", "ssubT", "smulT",
  "siadd", "sisub", "simul", "sifloordiv", "simod", "silshift", "sirshift", "siand", "sior", "sixor",
  "neg", "pos", "invert", "truth", "lt", "le", "gt", "ge", "eq", "ne", "is", "contains",
  "getitem", "setitem", "delitem", "PySlice", "tuple", "newSet", "setAdd", "newDict", "dictSet", "dictUpdate", "dictOf",
  "iter", "DONE", "unpack", "unpackEx", "toArray", "listItems", "fmt", "formatConvert", "fcat", "fbox", "callObj", "callKw", "callEx", "superOf", "superAttr", "superNoArgs", "newCell", "varCell", "withClassCell", "classCellGet",
  "defn", "dflt", "kwdflt", "tooManyArgs", "gname", "unboundLocal", "unboundFree", "yieldFrom", "yfr", "awaitIter", "markCoro",
  "raiseExc", "toPyExc", "excMatch", "withEnter", "withExit", "reraise", "excEnter", "excLeave", "classDef",
  "importModule", "importTop", "importAs", "importFromStmt", "importFrom", "importStar", "resolveRelative", "delattr", "Ellipsis", "T", "typeOf",
  "sortedKeys", "INTR", "interrupted",
];
const DIRECT_NAMES = RUNTIME_NAMES.join(", ");
const POLL_NAMES = RUNTIME_NAMES.map(n => n === "INTR" ? "POLL" : n).join(", ");

// Whether evaluating e can suspend its frame (yield, yield from, await),
// outside a lambda's body, which is its own frame; a lambda's defaults are
// evaluated in this one, so they count (the correctness review's CORR-FV-R3-2)
function suspends(e: any): boolean {
  if (e === null || typeof e !== "object") return false;
  if (Array.isArray(e)) return e.some(suspends);
  if (e.k === "Yield" || e.k === "YieldFrom" || e.k === "Await") return true;
  if (e.k === "Lambda") return [...e.args.args, ...e.args.kwonly].some((p: any) => suspends(p.default));
  for (const k of Object.keys(e)) if (k !== "k" && k !== "line" && suspends(e[k])) return true;
  return false;
}

// Whether a function's own code (not that of a def, lambda or class in it) names one of the stack functions:
// sys._getframe (logging's currentframe), sys._sagebrush_caught_frame (its tb_frame), traceback's format_stack and
// print_stack.  Such a function's calls are marked live while they run (R.frameEnter, R.frameLeave): traceback's
// stack functions format a frame saved earlier only when a call marked so proves it is still running (runtime
// stackItems); no other function pays for the mark.  A generator's or coroutine's frame is never marked (it is off
// the stack while suspended).
const STACK_NAMES = new Set(["_getframe", "currentframe", "_sagebrush_caught_frame", "format_stack", "print_stack"]);
// (a def's function marked live while it runs, and the name its JavaScript function has)
function isLive(scope: Scope, st: Extract<A.Stmt, { k: "FunctionDef" }>): boolean {
  return !scope.isGenerator && !scope.isAsync && namesStack(st.body);
}
function fnSelf(scope: Scope, st: Extract<A.Stmt, { k: "FunctionDef" }>): string {
  return js(st.name) + "$" + (isLive(scope, st) ? LIVE_MARK : "");
}
export function namesStack(e: any): boolean {
  if (e === null || typeof e !== "object") return false;
  if (Array.isArray(e)) return e.some(namesStack);
  if (e.k === "Name" && STACK_NAMES.has(e.id)) return true;
  if (e.k === "Attribute" && STACK_NAMES.has(e.attr)) return true;
  if (e.k === "FunctionDef" || e.k === "ClassDef" || e.k === "Lambda") return false;
  for (const k of Object.keys(e)) if (k !== "k" && k !== "line" && namesStack(e[k])) return true;
  return false;
}
// (a marked function's JS name ends with LIVE_MARK, which no Python name's can: runtime pyFrames reads it)
export const LIVE_MARK = "$F$";

// A call consumingCall or joinCall would run eagerly: `name(<genexp>)` or `X.join(<genexp>)` (by shape, before any
// name resolution, so it over-counts, which only lowers less). Each such call emits its generator expression twice
// (the eager loop and the generator), so one nested inside another would double the code at each level; only the
// innermost is lowered, and the code stays linear in the nesting.
const EAGER_NAMES = new Set(["tuple", "list", "set", "frozenset", "sum", "any", "all", "sorted", "min", "max"]);
function isEagerShape(n: any): boolean {
  if (n.k !== "Call" || n.args.length !== 1 || n.keywords.length !== 0 || n.args[0].k !== "Comp" || n.args[0].kind !== "gen") return false;
  return (n.func.k === "Name" && EAGER_NAMES.has(n.func.id)) || (n.func.k === "Attribute" && n.func.attr === "join");
}
function hasEagerCall(root: any): boolean {
  const stack: any[] = [root];
  while (stack.length) {
    const n = stack.pop();
    // (plain AST objects and arrays only: never a Scope or another class instance hung on a node)
    if (n === null || typeof n !== "object" || (!Array.isArray(n) && Object.getPrototypeOf(n) !== Object.prototype)) continue;
    if (Array.isArray(n)) { for (const c of n) stack.push(c); continue; }
    if (n !== root && typeof n.k === "string" && isEagerShape(n)) return true;
    for (const key in n) if (key !== "line" && key !== "col") stack.push(n[key]);
  }
  return false;
}
