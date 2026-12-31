import { notebookSession } from "../src/notebook-session";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyzeCell, ImportStarError, mangleLocals } from "../src/dataflow";
import { analysisFromWire, analysisToWire } from "../src/analysis-wire";
import { NotebookGraph } from "../src/notebook-graph";
import { parse } from "../pyparse/src/index";

// src/dataflow.ts against marimo itself: test/dataflow-oracle.json is what
// marimo's compile_cell says of thousands of cells (test/marimo_oracle.py).
// DATAFLOW_ORACLE=file compares against another such file.

const oracle: { marimo: string; cases: { code: string; defs?: string[]; refs?: string[]; deleted?: string[]; error?: string }[] } = JSON.parse(
  readFileSync(process.env.DATAFLOW_ORACLE ?? __dirname + "/../../test/dataflow-oracle.json", "utf8"),
);

const sorted = (s: Set<string>) => [...s].sort();

test(`definitions and references agree with marimo ${oracle.marimo}`, () => {
  const wrong: string[] = [];
  for (const c of oracle.cases) {
    let got: any;
    try {
      const a = analyzeCell(c.code, "c1", { strict: true });
      got = { defs: sorted(a.defs), refs: sorted(a.refs), deleted: sorted(a.deleted) };
    } catch (e: any) {
      got = { error: e instanceof ImportStarError ? "ImportStarError" : `${e?.constructor?.name}: ${e?.message}` };
    }
    const want = c.error ? { error: c.error } : { defs: c.defs, refs: c.refs, deleted: c.deleted };
    try {
      assert.deepEqual(got, want);
    } catch {
      wrong.push(`${JSON.stringify(c.code).slice(0, 300)}\n  marimo: ${JSON.stringify(want)}\n  ours:   ${JSON.stringify(got)}`);
    }
  }
  assert.equal(wrong.length, 0, `${wrong.length} of ${oracle.cases.length} differ:\n${wrong.slice(0, 15).join("\n")}`);
});

test("ours (not strict): marimo's analysis, plus the reads of a name's previous value that marimo does not count", () => {
  // Where we differ from marimo on purpose, as Python does (found by
  // test/fuzz-reactive.ts): what runs before the cell binds a name reads its
  // previous value (a default, a comprehension's first iterable, `x += 1`,
  // a function at the top level called before the definition below it), so
  // it is a reference.  On marimo's oracle: the same definitions and
  // deletions, and the same references plus some of names the cell defines.
  let n = 0, bare = 0, unevaluated = 0, unbound = 0;
  // (an annotation alone, `x: int`, binds nothing: marimo counts it as a
  // definition, we do not, REACT-44C5-1)
  // (a name a function binds, there its own: `del x` there deletes no global, as marimo has it)
  const fnBound = (code: string) => {
    const names = new Set<string>();
    const scan = (n: any, inFn: boolean): void => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach((x) => scan(x, inFn));
      if (n._type === "Name" && inFn && (n.ctx?._type === "Store" || n.ctx?._type === "Del")) names.add(n.id);
      for (const k of Object.keys(n)) if (k !== "_type") scan(n[k], inFn || (n._type === "FunctionDef" && k === "body"));
    };
    scan(parse(code, "exec"), false);
    return names;
  };
  const annotated = (code: string) => new Set<string>((parse(code, "exec") as any).body.filter((st: any) => st._type === "AnnAssign" && !st.value && st.target._type === "Name").map((st: any) => st.target.id));
  for (const c of oracle.cases) {
    if (c.error) continue;
    const a = analyzeCell(c.code, "c1");
    const missing = (c.defs ?? []).filter((d) => !a.defs.has(d));
    const only = missing.length ? missing.filter((d) => annotated(c.code).has(d)) : [];
    if (only.length) bare++;
    const local = (c.deleted ?? []).filter((d) => !a.deleted.has(d) && fnBound(c.code).has(d));
    assert.deepEqual([sorted(a.defs), sorted(a.deleted)], [(c.defs ?? []).filter((d) => !only.includes(d)), (c.deleted ?? []).filter((d) => !local.includes(d))], c.code);
    const extra = sorted(a.refs).filter((r) => !(c.refs ?? []).includes(r));
    // (marimo counts names in annotations Python never evaluates, in a
    // function or of a target that is not a simple name: we do not, REACT-3A97-1)
    const lost = (c.refs ?? []).filter((r) => !a.refs.has(r));
    // (nor a function's own name read before it is bound there, CPython's UnboundLocalError: marimo counts it)
    if (lost.length) {
      const inAnnotations = new Set<string>();
      const scan = (n: any, inAnn: boolean): void => {
        if (!n || typeof n !== "object") return;
        if (Array.isArray(n)) return n.forEach((x) => scan(x, inAnn));
        if (n._type === "Name" && inAnn) inAnnotations.add(n.id);
        for (const k of Object.keys(n)) if (k !== "_type") scan(n[k], inAnn || (n._type === "AnnAssign" && k === "annotation"));
      };
      scan(parse(c.code, "exec"), false);
      const inFunctions = fnBound(c.code);
      if (lost.some((r) => inAnnotations.has(r))) unevaluated++;
      else unbound++;
      assert.deepEqual(lost.filter((r) => !inAnnotations.has(r) && !inFunctions.has(r)), [], c.code);
    }
    assert.deepEqual(extra.filter((r) => !a.defs.has(r)), [], c.code);
    if (extra.length) n++;
  }
  assert.equal(n, 23);
  assert.equal(bare, 22);
  assert.equal(unevaluated, 2);
  assert.equal(unbound, 2);
  // a class's names are not seen from the bodies inside it; defaults and the
  // first iterable are evaluated in it; `del` in a class body; `x += 1`
  const refs = (code: string) => sorted(analyzeCell(code).refs);
  assert.deepEqual(refs("class D:\n    x = 1\n    y = (lambda: x)()"), ["x"]);
  assert.deepEqual(refs("class D:\n    x = 1\n    ys = [x for i in range(2)]"), ["range", "x"]);
  assert.deepEqual(refs("class D:\n    x = [1]\n    ys = [i for i in x]"), []);
  assert.deepEqual(refs("class D:\n    x = 1\n    def m(self, p=x):\n        return x"), ["x"]);
  assert.deepEqual(refs("class D:\n    def m(self, p=y):\n        return p\n    y = 5"), ["y"]);
  assert.deepEqual(refs("class D:\n    z = 1\n    del z\n    a = z"), ["z"]);
  // (only after the arm that deletes it: the other arms of an if, a match, or a try's handlers and else still read
  // the class's, issue #5482)
  assert.deepEqual(refs("class C:\n    x = 1\n    if flag: del x\n    else: result = x"), ["flag"]);
  assert.deepEqual(refs("class C:\n    x = 1\n    if flag: result = x\n    elif g: del x"), ["flag", "g"]);
  assert.deepEqual(refs("class C:\n    x = 1\n    if flag: del x\n    result = x"), ["flag", "x"]);
  assert.deepEqual(refs("class C:\n    x = 1\n    if flag:\n        del x\n        x = 2\n    result = x"), ["flag"]);
  assert.deepEqual(refs("class C:\n    x = 1\n    if a:\n        if b: del x\n        else: r = x\n    else: s = x"), ["a", "b"]);
  assert.deepEqual(refs("class C:\n    x = 1\n    if a:\n        if b: del x\n        else: r = x\n    else: s = x\n    t = x"), ["a", "b", "x"]);
  // (but only of a name the class surely bound: one bound in a compound statement or by a `:=` may be the global's
  // in the other arms too; PR #10110's review)
  assert.deepEqual(refs("class C:\n    if flag: x = 1\n    if flag: del x\n    else: result = x"), ["flag", "x"]);
  assert.deepEqual(refs("class C:\n    for i in r: x = 1\n    if flag: del x\n    else: result = x"), ["flag", "r", "x"]);
  assert.deepEqual(refs("class C:\n    y = a or (x := 1)\n    if flag: del x\n    else: result = x"), ["a", "flag", "x"]);
  assert.deepEqual(refs("class C:\n    x = 1\n    if a:\n        y = 1\n        del y\n    else: r = y"), ["a", "y"]);
  // (a handler may run after any part of the try's body: what the body deletes is unbound there, rebound or not)
  assert.deepEqual(refs("class C:\n    x = 1\n    try:\n        del x\n        f()\n        x = 2\n    except ValueError: del x\n    except TypeError: result = x"), ["TypeError", "ValueError", "f", "x"]);
  assert.deepEqual(refs("class C:\n    x = 1\n    try:\n        del x\n        x = 2\n    except E: pass\n    else: result = x"), ["E"]);
  // (after the try, a body that completes has bound them again, a handler not surely: a `_` name is looked up as Python
  // does, in the class's namespace, else the cell's own, #15415)
  const either = (n: any) => [n._type, n.id, n.alt];
  const eitherX = ["Name", "_x", "_cell_c_x"];
  const tt = parse("_x = 10\nclass C:\n    _x = 1\n    try:\n        del _x\n        _x = 2\n    except ValueError:\n        pass\n    result = _x", "exec");
  mangleLocals(tt, "c");
  assert.deepEqual(either(tt.body[1].body[2].value), eitherX);
  // (a `:=` in a method's default maybe binds the class's name)
  assert.deepEqual(refs("class C:\n    def method(self, p=True or (x := 1)): pass\n    if flag: del x\n    else: result = x"), ["flag", "x"]);
  // (`except*`'s handlers may all run, in turn; the else still excludes them)
  assert.deepEqual(refs("class C:\n    x = 1\n    try: f()\n    except* ValueError: del x\n    except* TypeError: result = x"), ["TypeError", "ValueError", "f", "x"]);
  assert.deepEqual(refs("class C:\n    x = 1\n    try: f()\n    except* ValueError: del x\n    else: result = x"), ["ValueError", "f"]);
  // (a class body's `del x` never deletes the module's x: it unbinds the class's, or raises NameError)
  assert.deepEqual([...analyzeCell("class C:\n    x = 1\n    try:\n        del x\n        f()\n        x = 2\n    except ValueError: del x").deleted], []);
  assert.deepEqual([...analyzeCell("class C:\n    try: del x\n    except NameError: result = x").deleted], []);
  assert.deepEqual([...analyzeCell("class C:\n    global x\n    del x").deleted], ["x"]);
  // (a `_` name the class may not have bound: either)
  const t = parse("_x = 10\nclass C:\n    if flag: _x = 1\n    if flag: del _x\n    else: result = _x", "exec");
  mangleLocals(t, "c");
  assert.deepEqual(either(t.body[1].body[1].orelse[0].value), eitherX);
  // (each read in the class's body, as the run has it; #15415)
  const priv = (code: string) => {
    const tree = parse(code, "exec");
    mangleLocals(tree, "c");
    const body = tree.body[tree.body.length - 1].body;
    const last = body[body.length - 1];
    return (last._type === "If" ? last.orelse[0] : last).value;
  };
  assert.equal(priv("class C:\n    def m(self, p=(_x := 1)): pass\n    if flag: del _x\n    else: result = _x").id, "_x");
  assert.deepEqual(either(priv("class C:\n    _x = 1\n    del _x\n    result = _x")), eitherX);
  assert.equal(priv("class C:\n    result = _x").id, "_cell_c_x");
  assert.deepEqual(either(priv("class C:\n    if flag: _x = 1\n    result = _x")), eitherX);
  // (whatever `locals` is in the cell)
  assert.deepEqual(either(priv("def f(locals): pass\nclass C:\n    if flag: _x = 1\n    result = _x")), eitherX);
  // (a class in a function: never the function's x, which it doesn't see)
  assert.deepEqual(refs("def f():\n    class C:\n        if flag: x = 1\n        r = x\n    x = 5\n    return C.r"), ["flag", "x"]);
  assert.deepEqual(refs("def f():\n    class C:\n        r = x\n    x = 5\n    return C.r"), []);
  // (a method reads the cell's, not the class's)
  assert.equal(priv("class C:\n    _x = 1\n    f = lambda: _x").body.id, "_cell_c_x");
  // (what the body may not have bound, or may have deleted, is the module's too: #17023, #15413, #15414)
  for (const [body, want] of [
    ["if flag: x = 1\nr = x", ["flag", "x"]],
    ["if flag: x = 1\nelse: x = 2\nr = x", ["flag"]],
    ["if flag: x = 1\nelse: raise E\nr = x", ["E", "flag"]],
    ["flag and (x := 1)\nr = x", ["flag", "x"]],
    ["(x := 1) and flag\nr = x", ["flag"]],
    ["y = flag and (x := 1) and x", ["flag"]],
    ["(x := 1) if flag else (x := 2)\nr = x", ["flag"]],
    ["(x := 1) if flag else 0\nr = x", ["flag", "x"]],
    ["0 < flag < (x := 1)\nr = x", ["flag", "x"]],
    ["assert flag, (x := 1)\nr = x", ["flag", "x"]],
    ["def m(self, p=flag and (x := 1)): pass\nr = x", ["flag", "x"]],
    ["x = 1\ntry:\n    del x\n    x = 2\n    raise V\nexcept V: del x\nr = x", ["V", "x"]],
    ["x = 1\ntry:\n    del x\n    x = f()\nexcept V: pass\nr = x", ["V", "f", "x"]],
    ["try: x = f()\nexcept V: x = 0\nr = x", ["V", "f"]],
    ["try: x = f()\nexcept V: raise\nr = x", ["V", "f"]],
    ["try: x = f()\nexcept V: pass\nr = x", ["V", "f", "x"]],
    ["try: x = f()\nfinally: r = x", ["f", "x"]],
    ["try: x = f()\nfinally: pass\nr = x", ["f"]],
    ["try: f()\nfinally: x = 1\nr = x", ["f"]],
    ["x = 1\ntry: f()\nexcept V as x: pass\nr = x", ["V", "f", "x"]],
    ["try: f()\nexcept V as x: r = x", ["V", "f"]],
    ["try: f()\nexcept x as x: r = x", ["f", "x"]],
    ["try: f()\nexcept V as x:\n    del x\n    r = x", ["V", "f", "x"]],
    ["x = 1\ntry:\n    try:\n        del x\n        f()\n        x = 2\n    finally: pass\nfinally: r = x", ["f", "x"]],
    ["for i in s: x = i\nr = x", ["s", "x"]],
    ["for x in x: pass", ["x"]],
    ["for x in s: r = x", ["s"]],
    ["x = 1\nfor i in s:\n    r = x\n    del x\n    x = i", ["s", "x"]],
    ["x = 1\nfor i in s:\n    if i: continue\n    x = 2\nr = x", ["s"]],
    ["while (x := f()): pass\nr = x", ["f"]],
    ["with s: x = f()\nr = x", ["f", "s", "x"]],
    ["with s as x: pass\nr = x", ["s"]],
    ["match v:\n    case [x]: pass\nr = x", ["v", "x"]],
    ["match v:\n    case [x]: r = x", ["v"]],
    ["match v:\n    case [x]: pass\n    case x: pass\nr = x", ["v"]],
    ["match v:\n    case [x]: pass\n    case _: r = x", ["v", "x"]],
    // (a pattern's values are looked up before it binds its names)
    ["match v:\n    case x.real as x: r = x", ["v", "x"]],
    ["match v:\n    case x if flag: pass\nr = x", ["flag", "v"]],
    // (a handler's type is evaluated after those before it; `except*`'s handlers run after one that raised)
    ["try: f()\nexcept (x := V): pass\nexcept E: r = x", ["E", "V", "f"]],
    ["try: f()\nexcept V: pass\nexcept (x := E): pass\nr = x", ["E", "V", "f", "x"]],
    ["x = 1\ntry: f()\nexcept* V:\n    del x\n    raise\nexcept* E: r = x", ["E", "V", "f", "x"]],
    // (`x += ...` reads x first; decorators, then defaults, then keyword-only ones)
    ["if flag: x = 1\nx += (x := 1)", ["flag", "x"]],
    ["def m(a=x, *, b=(x := 1)): pass", ["x"]],
    ["def m(a=(x := 1), *, b=x): pass", []],
    ["@f(x)\ndef m(a=(x := 1)): pass", ["f", "x"]],
    // (an annotation is evaluated when asked for: the class may have deleted the name by then)
    ["x = 1\ndef m() -> x: pass", []],
    ["x = 1\ndef m() -> x: pass\nif flag: del x", ["flag", "x"]],
  ] as [string, string[]][])
    assert.deepEqual(refs("class C:\n" + body.replace(/^/gm, "    ")), want, body);
  // (a match of many cases, a try of many handlers: linear too, and no recursion)
  const cases = "class C:\n    match 0:\n" + Array.from({ length: 20000 }, (_, i) => `        case ${i}: r${i % 100} = ${i}\n`).join("");
  const t2 = Date.now();
  assert.deepEqual(sorted(analyzeCell(cases).refs), []);
  assert.ok(Date.now() - t2 < 8000, `${Date.now() - t2} ms`);
  // (and a class's body of many ifs stays linear)
  const manyIn = "class C:\n" + Array.from({ length: 20000 }, (_, i) => `    v${i} = 1\n    if flag: v${i} = 2\n`).join("");
  const t1 = Date.now();
  assert.deepEqual(sorted(analyzeCell(manyIn).refs), ["flag"]);
  assert.ok(Date.now() - t1 < 8000, `${Date.now() - t1} ms`);
  // (the arms are followed only in a class's body: a cell of many ifs stays linear)
  const many = Array.from({ length: 30000 }, (_, i) => `v${i} = 1\nif flag: pass\n`).join("");
  const t0 = Date.now();
  assert.deepEqual(sorted(analyzeCell(many).refs), ["flag"]);
  assert.ok(Date.now() - t0 < 8000, `${Date.now() - t0} ms`);
  assert.deepEqual(refs("class C:\n    x = 1\n    match v:\n        case 1: del x\n        case _: result = x"), ["v"]);
  assert.deepEqual(refs("class C:\n    x = 1\n    try: f()\n    except E: del x\n    except F: r = x\n    else: s = x"), ["E", "F", "f"]);
  assert.deepEqual(refs("class C:\n    x = 1\n    try: f()\n    except E: del x\n    finally: result = x"), ["E", "f", "x"]);
  assert.deepEqual(refs("class C:\n    x = 1\n    try:\n        del x\n    except E: result = x"), ["E", "x"]);
  assert.deepEqual(refs("class A[T]:\n    def hello(self, x: T) -> T:\n        T"), []);
  assert.deepEqual(refs("y += 4"), ["y"]);
  // (a function at the top level may be called before the definition below it)
  assert.deepEqual(refs("def f():\n    return x\nx = 0"), ["x"]);
  assert.deepEqual(refs("def f():\n    def g():\n        return x\n    x = 0"), []);
  assert.deepEqual(refs("def g():\n    global h\n    h = 1"), []);
  // (a `:=` in a comprehension at the top level binds only if its element
  // runs, and a guarded one only if its branch does: a read, in the
  // comprehension or after it, may be of the previous value, as CPython has
  // it, #5479; one that surely runs binds for the rest of the element; in a
  // function the name is its local all the same)
  assert.deepEqual(refs("[(flag and (x := i), x) for i in items]\ny = x"), ["flag", "items", "x"]);
  assert.deepEqual(refs("[(flag and (x := i), x) for i in items]"), ["flag", "items", "x"]);
  assert.deepEqual(refs("[(flag or (x := i), x) for i in items]"), ["flag", "items", "x"]);
  assert.deepEqual(refs("[(x := i) if c else x for i in items]"), ["c", "items", "x"]);
  assert.deepEqual(refs("[0 > a < (x := i) or x for i in items]"), ["a", "items", "x"]);
  assert.deepEqual(refs("[((x := i), x) for i in items]\ny = x"), ["items", "x"]);
  assert.deepEqual(refs("[((x := i), x) for i in items]"), ["items"]);
  assert.deepEqual(refs("x = sum([(x := 2) + x for i in [0, 1]])"), ["sum"]);
  assert.deepEqual(refs("[y for i in items if (y := i)]"), ["items"]);
  assert.deepEqual(refs("[x + (x := i) for i in items]"), ["items", "x"]);
  assert.deepEqual(refs("{(x := i) for i in items}\nx"), ["items", "x"]);
  assert.deepEqual(refs("{(x := i): x for i in items}"), ["items"]);
  assert.deepEqual(refs("{x: (x := i) for i in items}"), ["items", "x"]);
  assert.deepEqual(refs("[([(x := i) for j in items], x) for i in items]"), ["items", "x"]);
  assert.deepEqual(refs("(x := i for i in items)\ny = x"), ["items", "x"]);
  assert.deepEqual(refs("x = 0\n[(flag and (x := i), x) for i in items]\ny = x"), ["flag", "items"]);
  assert.deepEqual(refs("def f():\n    [(flag and (x := i)) for i in items]\n    return x"), ["flag", "items"]);
  assert.deepEqual(refs("def f():\n    g = ((x := i) for i in items)\n    return x"), ["items"]);
  assert.deepEqual(sorted(analyzeCell("[(flag and (x := i), x) for i in items]\ny = x").defs), ["x", "y"]);
  // (#10010: a read in the same guarded part after its `:=`, or after an
  // `if` of the comprehension that ran all of an `and`, or after both
  // branches of a conditional, is of the new value)
  assert.deepEqual(refs("out = [flag and ((x := i), x) for i in items]"), ["flag", "items"]);
  assert.deepEqual(refs("[x for i in items if flag and (x := i)]"), ["flag", "items"]);
  assert.deepEqual(refs("[x for i in items if flag and (g and (x := i))]"), ["flag", "g", "items"]);
  assert.deepEqual(refs("[x for i in items if flag or (x := i)]"), ["flag", "items", "x"]);
  assert.deepEqual(refs("[x for i in items if flag and (g or (x := i))]"), ["flag", "g", "items", "x"]);
  assert.deepEqual(refs("[(a and (b and (x := i)) and x) for i in items]"), ["a", "b", "items"]);
  assert.deepEqual(refs("[(a and (b or (x := i)) and x) for i in items]"), ["a", "b", "items", "x"]);
  assert.deepEqual(refs("[((x := 1) if c else (x := 2), x) for i in items]"), ["c", "items"]);
  assert.deepEqual(refs("[((x := 1) if c else 0, x) for i in items]"), ["c", "items", "x"]);
  // (a dict display's keys and values in Python's order, k1 v1 k2 v2)
  assert.deepEqual(refs("out = list({0: x, (x := i): 0} for i in items)"), ["items", "list", "x"]);
  assert.deepEqual(refs("out = list({(x := i): 0, 0: x} for i in items)"), ["items", "list"]);
  // (a possible definition keeps a function's `global x` read)
  assert.deepEqual(refs("def f():\n    global x\n    return x\n[(x := i) for i in items]\nout = f()"), ["items", "x"]);
  // (#10010, round 2: a `global x` that nothing reads after it reads nothing)
  assert.deepEqual(refs("def identity(value: \"x\"):\n    global x\n    return value\n[(x := i) for i in items]\nprint(identity(5))"), ["items", "print"]);
  assert.deepEqual(refs("def f():\n    global x\n    del x\n[(x := i) for i in items]"), ["items", "x"]);
  // (and a `:=` at the top level in a part that may be skipped is a possible
  // definition after that part: a later read, here a later key, is of the
  // previous value; one both branches make, or in the same part, binds)
  assert.deepEqual(refs("print({0: flag and (x := 1), x: 0})"), ["flag", "print", "x"]);
  assert.deepEqual([...(analyzeCell("print({0: flag and (___ := 1), ___: 0})").outputs ?? [])], ["___"]);
  assert.deepEqual(refs("y = flag and (x := 1)\nprint(x)"), ["flag", "print", "x"]);
  assert.deepEqual(refs("y = (x := 1) and x"), []);
  assert.deepEqual(refs("y = (x := 1) if c else (x := 2)\nprint(x)"), ["c", "print"]);
  assert.deepEqual(refs("x = 1\nflag and (x := 2)\nprint(x)"), ["flag", "print"]);
  // (strict: marimo's, a definition)
  assert.deepEqual(sorted(analyzeCell("[((x := i), x) for i in items]\ny = x", "c", { strict: true }).refs), ["items"]);
  assert.deepEqual([...(analyzeCell("try:\n    1 // 0\nexcept ZeroDivisionError as x:\n    pass").unbinds ?? [])], ["x"]);
  // (a handler's name in a class body is not seen from the functions, lambdas, comprehensions and classes inside it,
  // which read the global; nor from a function declaring it `global`, #5483)
  const cls = "class C:\n    try: raise ValueError\n    except ValueError as x:\n";
  assert.deepEqual(refs(cls + "        def method(self): return x\ny = C().method()"), ["ValueError", "x"]);
  assert.deepEqual(refs(cls + "        f = lambda: x"), ["ValueError", "x"]);
  assert.deepEqual(refs(cls + "        ys = [x for i in range(2)]"), ["ValueError", "range", "x"]);
  assert.deepEqual(refs(cls + "        class D:\n            z = x"), ["ValueError", "x"]);
  // (a name the method binds anywhere is its own, even read before the binding: CPython's UnboundLocalError, not the
  // global; review of #10111)
  assert.deepEqual(refs(cls + "        def m(self):\n            x += 1"), ["ValueError"]);
  const loop = "        def m(self):\n            for i in (0, 1):\n";
  assert.deepEqual(refs(cls + loop + "                if i: x += 1\n                else: x = 6\n            return x"), ["ValueError"]);
  assert.deepEqual(refs(cls + loop + "                if i: del x\n                x = i\n            return x"), ["ValueError"]);
  assert.deepEqual(refs("def f():\n    for i in (0, 1):\n        if i: return y\n        y = 1"), []);
  assert.deepEqual(refs("def f():\n    [y := 1 for _ in range(3)]\n    return y"), ["range"]);
  assert.deepEqual(refs("def f():\n    return [y for y in range(3)], y"), ["range", "y"]);
  // (... and a `_`-name it binds stays its own, not renamed to the cell's)
  const tree = parse("class C:\n    try: raise ValueError\n    except ValueError as _x:\n" + loop + "                if i: return _x\n                _x = 12", "exec");
  mangleLocals(tree, "c");
  const ids: string[] = [];
  const walk = (n: any): void => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== "object") return;
    if (n._type === "Name" && n.id.endsWith("_x")) ids.push(`${n.id}:${n.ctx._type}`);
    for (const k of Object.keys(n)) if (k !== "_type") walk(n[k]);
  };
  walk(tree);
  assert.deepEqual(ids, ["_x:Load", "_x:Store"]);
  // (`global x` then `x += 1`: a read of the global, not only the statement's)
  assert.deepEqual(refs(cls + "        def m(self):\n            global x\n            x += 1\nC().m()"), ["ValueError", "x"]);
  assert.deepEqual(refs("def m():\n    global x\n    x += 1"), ["x"]);
  assert.deepEqual(refs("def m():\n    global x\n    x = 1"), []);
  // (`__class__` in a function inside a class is the class (CPython's implicit cell); in the class's own body, a
  // comprehension there, a nested class's body or a default, the global)
  assert.deepEqual(refs("class C:\n    try: raise ValueError\n    except ValueError as __class__:\n        def m(self): return __class__.__name__"), ["ValueError"]);
  assert.deepEqual(refs("class C:\n    f = lambda: __class__"), []);
  assert.deepEqual(refs("class C:\n    y = [__class__ for _ in (1,)]"), ["__class__"]);
  assert.deepEqual(refs("class C:\n    class D:\n        z = __class__"), ["__class__"]);
  assert.deepEqual(refs("class C:\n    def m(self, p=__class__): return p"), ["__class__"]);
  // (a class body that binds a name anywhere looks it up in the class, then the module: never in the functions
  // around it, not even one binding it as its own, as a handler's name or as `__class__`; review 2 of #10111)
  const inF = (body: string, after = "") => `def f():\n    class C:\n${body}${after}\n    return C.z\nprint(f())`;
  assert.deepEqual(refs(inF("        z = x\n        x = 2", "\n    try: raise ValueError\n    except ValueError as x: pass")), ["ValueError", "print", "x"]);
  assert.deepEqual(refs("def f():\n    x = 1\n    class C:\n        z = x\n        x = 2\n    return C.z"), ["x"]);
  assert.deepEqual(refs("def f():\n    try: raise ValueError\n    except ValueError as x:\n        class C:\n            z = x\n            x = 2\n        return C.z"), ["ValueError", "x"]);
  assert.deepEqual(refs("class C:\n    def m(self):\n        class D:\n            z = __class__\n            __class__ = 1\n        return D.z"), ["__class__"]);
  // (not when it does not bind it there, or binds it before the read, or reads it in a comprehension)
  assert.deepEqual(refs("def f():\n    x = 1\n    class C:\n        z = x\n    return C.z"), []);
  assert.deepEqual(refs("def f():\n    x = 1\n    class C:\n        x = 2\n        z = x\n    return C.z"), []);
  assert.deepEqual(refs("def f():\n    x = 1\n    class C:\n        z = [x for i in (1,)]\n        x = 2\n    return C.z"), []);
  // (an output name, `_`, and a `_`-name: the notebook's and the cell's, renamed as at the top level)
  assert.deepEqual(sorted(analyzeCell(inF("        z = _\n        _ = 1", "\n    _ = 2")).outputs ?? new Set()), ["_"]);
  const tree2 = parse("_x = 7\ndef m():\n    class D:\n        z = _x\n        _x = 1\n    _x = 2\n    return D.z", "exec");
  mangleLocals(tree2, "c");
  ids.length = 0;
  walk(tree2);
  assert.deepEqual(ids, ["_cell_c_x:Store", "_x:Load", "_x:Store", "_x:Store"]);
  assert.equal(tree2.body[1].body[0].body[0].value.alt, "_cell_c_x");
  assert.deepEqual(refs(cls + "        y = x"), ["ValueError"]);
  assert.deepEqual(refs(cls + "        ys = [i for i in x]"), ["ValueError"]);
  assert.deepEqual(refs(cls + "        def m(self, p=x): return p"), ["ValueError"]);
  assert.deepEqual(refs("try: raise ValueError\nexcept ValueError as x:\n    def f(): return x"), ["ValueError"]);
  assert.deepEqual(refs("def g():\n    try: raise ValueError\n    except ValueError as x:\n        def h(): return x\n        return h()"), ["ValueError"]);
  assert.deepEqual(refs("def g():\n    try: raise ValueError\n    except ValueError as x:\n        def h():\n            global x\n            return x\n        return h()"), ["ValueError", "x"]);
  assert.deepEqual(refs("try: raise ValueError\nexcept ValueError as x:\n    class C:\n        try: raise KeyError\n        except KeyError as x:\n            def m(self): return x"), ["KeyError", "ValueError"]);
  // (marimo's own analysis, strict, still drops every read of an open handler's name)
  assert.deepEqual(sorted(analyzeCell(cls + "        def method(self): return x", "c", { strict: true }).refs), ["ValueError"]);
});

test("a cell reads a name wherever some way through it reads the name before surely setting it", () => {
  const cell = (code: string, mode: "python" | "sage" | "matlab" | "magma" = "python") => analyzeCell(code, "c", { mode });
  const reads = (code: string, mode?: Parameters<typeof cell>[1]) => { const a = cell(code, mode); return a.refs.has("x") || !!a.maybeReads?.has("x"); };
  // [the cell's code, whether it reads another cell's x]
  const rows: [string, boolean][] = [
    // an if: one arm sets it, both do, the other leaves, its test is a constant
    ["if c:\n    x = 2\ny = x", true],
    ["if c:\n    x = 2\nelse:\n    x = 3\ny = x", false],
    ["if c:\n    x = 2\nelif d:\n    x = 3\ny = x", true],
    ["if c:\n    x = 2\n    y = x", false],
    ["if c:\n    y = x\nx = 2", true],
    ["if c:\n    if d:\n        x = 1\n    else:\n        x = 2\nelse:\n    x = 3\ny = x", false],
    ["if not c:\n    raise ValueError\nelse:\n    x = 1\ny = x", false],
    ["if True:\n    x = 2\ny = x", false],
    ["if False:\n    x = 2\ny = x", true],
    ["if c:\n    x: int = 2\ny = x", true],
    ["if c:\n    import math as x\ny = x", true],
    ["if c:\n    def x(): pass\nx()", true],
    ["if c:\n    class x: pass\nx()", true],
    ["if c:\n    def x(n): return x(n - 1)", false],
    ["if (x := f()) and c:\n    y = x\nz = x", false],
    ["if c and (x := f()):\n    pass\ny = x", true],
    // loops: none of their turns may run, unless the list is there to see or only a break ends it
    ["for i in items:\n    x = i\ny = x", true],
    ["for x in items:\n    y = x", false],
    ["for x in items:\n    pass\ny = x", true],
    ["for x in items:\n    pass\nelse:\n    y = x", true],
    ["for x in [1, 2]:\n    pass\ny = x", false],
    ["for x in [*items]:\n    pass\ny = x", true],
    ["for i in [1, 2]:\n    x = i\ny = x", false],
    ["for i in [1, 2]:\n    if i == c: continue\n    x = i\ny = x", true],
    ["for i in [1, 2]:\n    if i == c: break\n    x = i\ny = x", true],
    ["for i in [1, 2]:\n    x = i\n    if i == c: break\ny = x", false],
    ["for i in [1, 2]:\n    if c: break\nelse:\n    x = 1\ny = x", true],
    ["for i in [1, 2]:\n    print(x)\n    x = i", true],
    ["while c:\n    x = 1\ny = x", true],
    ["while (x := f()):\n    pass\ny = x", false],
    ["while True:\n    x = f()\n    if x: break\ny = x", false],
    ["while True:\n    if c: break\n    x = f()\ny = x", true],
    ["while True:\n    for i in items:\n        if i: break\n    x = 1\n    break\ny = x", false],
    ["while True:\n    for i in items:\n        pass\n    else:\n        break\n    x = 1\ny = x", true],
    // try, match, with, assert
    ["try:\n    x = f()\nexcept ValueError:\n    pass\ny = x", true],
    ["try:\n    x = f()\nexcept ValueError:\n    x = 0\ny = x", false],
    ["try:\n    x = f()\nexcept ValueError:\n    raise\ny = x", false],
    ["try:\n    x = f()\nexcept ValueError:\n    y = x", true],
    ["try:\n    x = f()\nfinally:\n    y = x", true],
    ["try:\n    f()\nexcept ValueError:\n    x = 0\nelse:\n    x = 1\ny = x", false],
    ["try:\n    import math as x\nexcept ImportError:\n    x = None\ny = x", false],
    ["try:\n    f()\nfinally:\n    x = 1\ny = x", false],
    ["try:\n    x = f()\nexcept* ValueError:\n    pass\ny = x", true],
    ["match c:\n    case 1:\n        x = 1\ny = x", true],
    ["match c:\n    case 1:\n        x = 1\n    case _:\n        x = 2\ny = x", false],
    ["match c:\n    case [x]:\n        y = x", false],
    ["match c:\n    case [x]:\n        pass\ny = x", true],
    ["with f():\n    x = 1\ny = x", true],
    ["with f() as x:\n    pass\ny = x", false],
    ["with f():\n    x = 1\n    y = x", false],
    ["assert c, (x := 1)\ny = x", true],
    // augmented assignment and del
    ["if c:\n    x = 2\nx += 1", true],
    ["x = 2\nx += 1", false],
    ["if c:\n    x = 2\ndel x", true],
    ["x = 2\nif c:\n    del x\ny = x", false],
    // a walrus and a comprehension
    ["c and (x := 1)\ny = x", true],
    ["y = [(x := i) for i in items]\nz = x", true],
    ["if c:\n    x = 1\ny = [(x := i) for i in items]\nz = x", true],
    ["y = [(x := i) for i in items]\nif c:\n    x = 1\nz = x", true],
    ["y = [(x := i) for i in items]\nx = 1\nz = x", false],
    ["if c:\n    x = 1\ny = [x for i in items]", true],
    ["y = [x for x in items]", false],
    // functions, lambdas and classes see the name as the cell has it
    ["if c:\n    x = 2\nf = lambda: x", true],
    ["if c:\n    x = 2\ndef f():\n    return x", true],
    ["if c:\n    x = 2\ndef f(a=x):\n    return a", true],
    ["if c:\n    x = 2\ndef f(x):\n    return x", false],
    ["if c:\n    x = 2\nclass C:\n    a = x", true],
    ["x = 2\nf = lambda: x", false],
    ["def f():\n    global x\n    return x\nif c:\n    x = 2\nf()", true],
    ["def f():\n    global x\n    x = 1\nif c:\n    f()\ny = x", true],
    ["def f():\n    if c:\n        x = 1\n    return x", false],
    ["class C:\n    global x\n    x = 1\ny = x", false],
    ["class C:\n    global x\n    if c:\n        x = 1\ny = x", true],
  ];
  assert.deepEqual(rows.filter(([code, want]) => reads(code) !== want).map(([code, want]) => `${want ? "missed" : "not a read"}: ${code}`), []);
  // the name stays one the cell defines, and none it deletes of another's
  for (const code of ["if c:\n    x = 2\ny = x", "if c:\n    x = 2\ndel x"]) {
    const a = analyzeCell(code);
    assert.deepEqual([a.defs.has("x"), a.deleted.has("x"), !!a.mutations?.has("x")], [true, false, false], code);
  }
  // an output name so set is the interpreter's too
  assert.deepEqual([...(analyzeCell("if c:\n    ___ = 1\nprint(___)").outputs ?? [])], ["___"]);
  assert.deepEqual([...(analyzeCell("___ = 1\nprint(___)").outputs ?? [])], []);
  // kept apart from the names it reads whatever it sets itself, which other cells conflict with
  const both = (code: string) => { const a = cell(code); return [sorted(a.refs), sorted(a.maybeReads ?? new Set())]; };
  assert.deepEqual(both("if c:\n    x = 2\ny = x"), [["c"], ["x"]]);
  assert.deepEqual(both("y = x\nif c:\n    x = 2\ny = x"), [["c", "x"], []]);
  assert.deepEqual(both("if c:\n    x = 2\nx += 1\ny = x"), [["c"], ["x"]]);
  assert.deepEqual(both("x = 2\ny = x"), [[], []]);
  // strict: marimo's analysis, in which a definition anywhere above is one
  const strict = analyzeCell("if c:\n    x = 2\ny = x", "c", { strict: true });
  assert.deepEqual([sorted(strict.refs), strict.maybeReads], [["c"], undefined]);
  // Sage and the translated languages, through the same tree
  assert.ok(reads("if c:\n    x = 2/3\ny = x^2", "sage"));
  assert.ok(reads("if c\n  x = 2;\nend\ny = x;", "matlab"));
  assert.ok(!reads("if c\n  x = 2;\nelse\n  x = 3;\nend\ny = x;", "matlab"));
  assert.ok(!reads("x = 2;\ny = x;\nx(2) = 5;", "matlab"));
  assert.ok(reads("if c then x := 2; end if;\ny := x;", "magma"));
  const magma: [string, boolean][] = [
    ["x := 2;\ny := x;", false], ["if c then x := 2; else x := 3; end if;\ny := x;", false], ["x := 2; x +:= 1; x[1] := 5; print x;", false],
    ["x +:= 1;", true], ["for i in [1..3] do x := i; end for; y := x;", false], ["for i in [1..n] do x := i; end for; y := x;", true],
    ["for i in [3..1] do x := i; end for; y := x;", true], ["for i := 5 to 1 by -1 do x := i; end for; y := x;", false],
    ["for i in [4, 5] do for j in {1, 2} do x := j; end for; end for; y := x;", false], ["for i in [] do x := i; end for; y := x;", true],
    ["for i in [1..3] do if i eq c then break; end if; x := i; end for; y := x;", true], ["repeat x := f(); until x eq 1; y := x;", false],
    ["while c do x := 1; end while; y := x;", true], ["try x := f(); catch e y := 1; end try; y := x;", true],
    ["try x := f(); catch e x := 0; end try; y := x;", false], ["try f(); catch e x := 0; end try; y := x;", true],
  ];
  assert.deepEqual(magma.filter(([code, want]) => reads(code, "magma") !== want), []);
  // a timed statement runs as it would untimed
  for (const code of ["%time x = 3\ny = x", "%%time\nx = 3\ny = x"]) assert.ok(!reads(code), code);
});

test("marimo's documented examples", () => {
  const a = (code: string) => {
    const r = analyzeCell(code, "c", { strict: true });
    return { defs: sorted(r.defs), refs: sorted(r.refs), deleted: sorted(r.deleted) };
  };
  // mutations are references, not definitions
  assert.deepEqual(a("v[1] = 5"), { defs: [], refs: ["v"], deleted: [] });
  assert.deepEqual(a("z.x = 10"), { defs: [], refs: ["z"], deleted: [] });
  // `_`-names are the cell's own
  assert.deepEqual(a("_t = f(x)\ny = _t + 1"), { defs: ["y"], refs: ["f", "x"], deleted: [] });
  // global in a function defines
  assert.deepEqual(a("def g():\n    global h\n    h = 1"), { defs: ["g", "h"], refs: [], deleted: [] });
  assert.deepEqual(a("del q"), { defs: [], refs: ["q"], deleted: ["q"] });
  // a capture defined later in the cell is not a reference
  assert.deepEqual(a("def f():\n    print(x)\nx = 0"), { defs: ["f", "x"], refs: ["print"], deleted: [] });
  assert.throws(() => analyzeCell("from m import *"), ImportStarError);
});

test("Sage var() and f(t) = ...: an assigned var() defines its names; a read before the injection stays a read (audit B1299)", () => {
  const sa = (code: string) => {
    const r = analyzeCell(code, "c", { mode: "sage" });
    return { defs: [...r.defs].sort(), refs: [...r.refs].sort() };
  };
  // (an assignment of var()'s value defines the variable too, as running it does)
  assert.deepEqual(sa('a = var("u")'), { defs: ["a", "u"], refs: ["var"] });
  // (f(t) = t^2 runs var("t"): t is defined, and not a reference)
  assert.deepEqual(sa("f(t) = t^2").defs, ["f", "t"]);
  assert.ok(!sa("f(t) = t^2").refs.includes("t"));
  // (a read before the cell's own var() is the earlier provider's: a reference)
  assert.deepEqual(sa('a = u\nvar("u")'), { defs: ["a", "u"], refs: ["u", "var"] });
  // (a read after it is the cell's own)
  assert.deepEqual(sa('var("u")\na = u'), { defs: ["a", "u"], refs: ["var"] });
});

test("Sage var(): names of any script define; a private one with keywords is the cell's own", () => {
  assert.ok(analyzeCell("var('α')", "c", { mode: "sage" }).defs.has("α"));
  assert.ok(analyzeCell("var('α β', domain='real')", "c", { mode: "sage" }).defs.has("β"));
  for (const code of ["var('_x', domain='real')", "var('_x', latex_name='t')"]) {
    const tree: any = parse(code, "exec");
    mangleLocals(tree, "abc", { sage: true });
    const call = tree.body[0].value;
    assert.equal(call.func.func.attr, "_cell_func");
    assert.deepEqual([call.func.args[0].value, call.func.args[1].id, call.args[0].value, call.keywords.length], ["_cell_abc", "var", "_x", 1]);
  }
});

test("a private name a function declares `global` is the cell's wherever the function binds it", () => {
  const names = (code: string) => {
    const tree = parse(code, "exec"), out: string[] = [];
    mangleLocals(tree, "c");
    const walk = (n: any): void => {
      if (Array.isArray(n)) return n.forEach(walk);
      if (!n || typeof n !== "object") return;
      if (n._type === "Name") out.push(n.id);
      if (n._type === "Global") out.push(...n.names);
      if (n._type === "alias") out.push(n.asname);
      for (const k of Object.keys(n)) if (k !== "_type") walk(n[k]);
    };
    walk(tree.body);
    return [...new Set(out.filter((n) => /_n$/.test(n)))];
  };
  for (const body of ["_n = 1", "_n += 1", "for _n in (1, 2): pass", "import m as _n", "del _n", "(_n := 1)", "_n = _n + 1\n    return lambda: _n"])
    assert.deepEqual(names(`_n = 0\ndef f():\n    global _n\n    ${body}\nf()\nprint(_n)`), ["_cell_c_n"], body);
  assert.deepEqual(names("class C:\n    global _n\n    _n = 1"), ["_cell_c_n"]);
  // (without the declaration: the function's own)
  assert.deepEqual(names("def f():\n    _n = 1\n    return _n"), ["_n"]);
});

test("a private name in a reactive cell has the value Python gives it", async () => {
  const messages: any[] = [];
  const session = notebookSession((m) => messages.push(m), { captureStreams: true });
  await session.ready;
  let id = 0;
  const run = async (code: string) => {
    await session.handle({ id: ++id, code, mangle: `k${id}` });
    return messages.filter((m) => m.id === id && m.stream).map((m) => m.text).join("").trim();
  };
  const cls = (body: string, end = "print(C.r)") => `_x = 10\nclass C:\n${body.replace(/^/gm, "    ")}\n${end}`;
  // (first, another cell takes the name `locals`)
  await run("locals = lambda: {}");
  for (const [code, want] of [
    [cls("if True: _x = 1\nr = _x"), "1"],
    [cls("if False: _x = 1\nr = _x"), "10"],
    ["def f(locals): pass\n" + cls("if False: _x = 1\nr = _x"), "10"],
    [cls("_x = 1\ndel _x\nr = _x"), "10"],
    [cls("_x += 1\nr = _x", "print(C.r, _x)"), "11 10"],
    [cls("try: 1/0\nexcept (_x := TypeError): pass\nexcept Exception: r = _x is TypeError"), "True"],
    [cls("if False: _x = 1\ndef g() -> _x: pass\nr = g.__annotations__['return']"), "10"],
    [cls("def g() -> _x: pass\n_x = 3", "print(C.g.__annotations__['return'])"), "3"],
    ['class C:\n    global _n\n    _n = 2\n    del _n\nprint("ok")', "ok"],
    ["_n = 0\ndef outer(_n):\n    def f():\n        global _n\n        _n = 1\n        return _n\n    return f()\nprint(outer(8), _n)", "1 1"],
    ["_n = 0\ndef f():\n    global _n\n    [(_n := i) for i in [7]]\nf()\nprint(_n)", "7"],
    ["_n = 0\ndef f():\n    global _n\n    def g(a=(_n := 8)): pass\nf()\nprint(_n)", "8"],
    ["_n = 0\ndef f():\n    def g(a=[(_n := i) for i in [9]]): pass\n    return _n\nprint(f(), _n)", "9 0"],
    ["_n = 0\ndef f():\n    global _n\n    try: 1/0\n    except Exception as _n: pass\nf()\ntry: print(_n)\nexcept NameError: print('gone')", "gone"],
    ["_n = 0\ntry: 1/0\nexcept Exception as _n: print(type(_n).__name__)\ntry: print(_n)\nexcept NameError: print('gone')", "ZeroDivisionError\ngone"],
  ])
    assert.equal(await run(code), want, code);
});

test("import * is refused in Sagebrush's words: why, and the way forward (no 'marimo')", () => {
  const msg = (code: string) => {
    try {
      analyzeCell(code, "c1");
    } catch (e: any) {
      assert.ok(e instanceof ImportStarError, String(e));
      return String(e.message);
    }
    assert.fail("no ImportStarError for " + code);
  };
  const m = msg("from pylab import *");
  assert.match(m, /^`from pylab import \*` can't be used here: Sagebrush reruns the cells that use a cell's names when it changes, so it must know which names each cell defines/);
  assert.match(m, /`import pylab as plt`/);
  assert.match(m, /`from pylab import plot, show`/);
  assert.doesNotMatch(m, /marimo/i);
  // (a module with no example of its own: generic names; a relative import keeps its dots)
  assert.match(msg("from os.path import *"), /`import os\.path`\) or the names you use \(`from os\.path import a, b`\)/);
  assert.match(msg("x = 1\nfrom ..pkg import *"), /`from \.\.pkg import \*`/);
});

test("IPython's output names (_, __, ___, _N) read in a cell that doesn't bind them: the interpreter's, never renamed", () => {
  const names = (code: string) => {
    const tree: any = parse(code, "exec");
    mangleLocals(tree, "abc");
    const out: string[] = [];
    const walk = (n: any) => { if (n && typeof n === "object") { if (n._type === "Name") out.push(n.id); for (const k of Object.keys(n)) if (k !== "_type") walk(n[k]); } };
    walk(tree.body);
    return out;
  };
  assert.deepEqual(names("_ * 2"), ["_"]);
  assert.deepEqual(names("print(_, __, ___, _1, _23)"), ["print", "_", "__", "___", "_1", "_23"]);
  assert.deepEqual(names("def f():\n    return _3"), ["_3"]);
  // (bound in the cell: its own, at every use, as marimo has it)
  assert.deepEqual(names("_ = 5\nprint(_)"), ["_cell_abc_", "print", "_cell_abc_"]);
  assert.deepEqual(names("for _ in r:\n    pass"), ["_cell_abc_", "r"]);
  assert.deepEqual(names("_2 = 1\n_2"), ["_cell_abc_2", "_cell_abc_2"]);
  // (any other private name: the cell's own, read or bound)
  assert.deepEqual(names("_x = 1\nprint(_x, _y)"), ["_cell_abc_x", "print", "_cell_abc_x", "_cell_abc_y"]);
  // (and none of them is a definition or a reference in the graph)
  const a = analyzeCell("print(_ * 2, _1)\nfor _ in r:\n    pass", "abc");
  assert.deepEqual([...a.defs], []);
  assert.deepEqual([...a.refs].sort(), ["print", "r"]);
});

test("a cell's outputs: the output names it reads without binding them (_, __, ___; not _N)", () => {
  const outs = (code: string, mode?: "python" | "sage" | "matlab" | "magma") => [...(analyzeCell(code, "c", mode ? { mode } : {}).outputs ?? [])].sort();
  assert.deepEqual(outs("_"), ["_"]);
  assert.deepEqual(outs("print(_, __, ___, _1)"), ["_", "__", "___"]);
  // (read in a function or a comprehension: still the interpreter's, read when it runs)
  assert.deepEqual(outs("def f():\n    return __\n[___ for i in range(2)]"), ["__", "___"]);
  // (bound in the cell: the cell's own, not an output read)
  assert.deepEqual(outs("_ = 5\nprint(_)"), []);
  assert.deepEqual(outs("for _ in range(3):\n    pass"), []);
  assert.deepEqual(outs("_2 * 2"), []);
  assert.deepEqual(outs("x = 1"), []);
  // (Sage too; MATLAB and Magma have no output names)
  assert.deepEqual(outs("_ + 1", "sage"), ["_"]);
  assert.deepEqual(outs("x = 1;", "matlab"), []);
  // (and an output name is still neither a definition nor a reference)
  const a = analyzeCell("y = _ + __");
  assert.deepEqual([...a.defs], ["y"]);
  assert.ok(!a.refs.has("_") && !a.refs.has("__"));
});


test("an analysis crosses to the page (the analyzer worker's messages) with every field: unbinds, mayShow (B1301 #6)", () => {
  for (const code of ["x = 5", "try:\n    1 // 0\nexcept ZeroDivisionError as x:\n    pass", "v.append(1)\nimport numpy as np\n_", "x", "del y", "if c: x = 1\nprint(x)"]) {
    const a = analyzeCell(code);
    // (as the worker posts it and the page reads it: structured clone; JSON as the strictest such channel)
    assert.deepEqual(analysisFromWire(JSON.parse(JSON.stringify(analysisToWire(a)))), a, code);
  }
  // (#6: a cell that only unbinds x, through the worker, still does)
  const w = analysisFromWire(JSON.parse(JSON.stringify(analysisToWire(analyzeCell("try:\n    1 // 0\nexcept ZeroDivisionError as x:\n    pass")))));
  assert.deepEqual([...(w.unbinds ?? [])], ["x"]);
  // (Sage var()'s soft definitions, injects, cross too: the page's graph reads them, Codex #5436)
  const sv = analyzeCell("a = var('u')", "c", { mode: "sage" });
  assert.deepEqual(analysisFromWire(JSON.parse(JSON.stringify(analysisToWire(sv)))), sv);
  assert.deepEqual([...(sv.injects ?? [])], ["u"]);
});

// ---- Codex's round 1 on #5436 (audit B1299): var()'s names are soft definitions, reads before its call references
test("Sage var(): a name var() binds yields to an ordinary definition and to other var()s: no multiple definition (Codex #5436 1, 2)", () => {
  const g = (cells: string[]) => new NotebookGraph(cells.map((code, i) => ({ id: `c${i}`, code })), { analyze: (code, id) => analyzeCell(code, id, { mode: "sage" }) });
  for (const cells of [
    ["u = 7", "a = var('u')", "print(a, u)"],
    ["f(t) = t^2", "g(t) = t + 1", "print(t, f(3), g(3))"],
    ["u = 7", "a = u\nvar('u v')\nprint(a, u, v)"],
    ["vals = [u for u in [1, 2]]\nvar('u')\nb = u\nprint(vals, b)", "var('u', domain='real')\nprint('done')"],
  ]) assert.deepEqual([...g(cells).errors.keys()], [], JSON.stringify(cells));
  // (one var() alone still defines: a reader in another cell runs after it)
  assert.ok(g(["a = var('u')", "print(u)"]).parents("c1").has("c0"));
});

test("Sage var(): which reads are references: before or in the var() statement, as Python scopes them (Codex #5436 2, 3, 5, 9)", () => {
  const refs = (code: string) => [...analyzeCell(code, "c", { mode: "sage" }).refs].sort();
  assert.ok(!refs("vals = [u for u in [1, 2]]\nvar('u')\nb = u").includes("u"));
  assert.ok(refs("a = var('u', domain=u)\nprint(a)").includes("u"));
  assert.ok(refs("u += [1]\na = var('u')").includes("u"));
  assert.ok(!refs("var('u')\nb = u").includes("u"));
  // (linear: 3000 var() statements, each read after)
  const big = Array.from({ length: 3000 }, (_, i) => `var('u${i}')\na${i} = u${i}`).join("\n");
  const t = Date.now();
  const a = analyzeCell(big, "c", { mode: "sage" });
  assert.ok(Date.now() - t < 2000, `${Date.now() - t} ms`);
  assert.equal(a.defs.size, 6000);
  assert.deepEqual([...a.refs], ["var"]);
});

test("Sage var(): a shadowed var binds nothing; annotated assignments and lists of names bind (Codex #5436 4, 6)", () => {
  const defs = (code: string) => [...analyzeCell(code, "c", { mode: "sage" }).defs].sort();
  assert.deepEqual(defs("var = str.upper\na = var('u')"), ["a", "var"]);
  assert.deepEqual(defs("a: object = var('u')"), ["a", "u"]);
  assert.deepEqual(defs("a = var(['u', 'v'])"), ["a", "u", "v"]);
});

test("Sage var(): a var() or function() inside an if, for, while, try, with or match block binds its names, not in a def (#5466)", () => {
  const sa = (code: string) => {
    const r = analyzeCell(code, "c", { mode: "sage" });
    return { defs: [...r.defs].sort(), refs: [...r.refs].sort(), injects: [...(r.injects ?? [])].sort() };
  };
  assert.deepEqual(sa("if True:\n    var('u')"), { defs: ["u"], refs: ["var"], injects: ["u"] });
  assert.deepEqual(sa("for i in range(1):\n    var('u')").defs, ["i", "u"]);
  assert.deepEqual(sa("while True:\n    var('u')\n    break").injects, ["u"]);
  assert.deepEqual(sa("try:\n    var('u')\nexcept Exception:\n    pass").injects, ["u"]);
  assert.deepEqual(sa("try:\n    pass\nexcept Exception:\n    pass\nelse:\n    pass\nfinally:\n    function('f')").injects, ["f"]);
  assert.deepEqual(sa("with open('x') as fh:\n    if fh:\n        var('u v')").injects, ["u", "v"]);
  assert.deepEqual(sa("match 1:\n    case 1:\n        var('u')").injects, ["u"]);
  // (a def's or class's body is not module level: binds nothing)
  assert.deepEqual(sa("def g():\n    var('u')").injects, []);
  assert.deepEqual(sa("class C:\n    var('u')").injects, []);
  // (reads in order: before the nested var() a reference, after it the cell's own)
  assert.ok(sa("if u:\n    var('u')").refs.includes("u"));
  assert.ok(sa("for x in u:\n    var('u')").refs.includes("u"));
  assert.ok(!sa("if True:\n    var('u')\n    print(u)").refs.includes("u"));
  assert.ok(sa("if True:\n    print(u)\n    var('u')").refs.includes("u"));
  // (a var bound by a loop target or inside a block shadows from there on)
  assert.deepEqual(sa("for var in [str]:\n    var('u')").injects, []);
  assert.deepEqual(sa("if True:\n    var = str\n    var('u')").injects, []);
  // (the page: a reader below the nested var() runs after it)
  const g = new NotebookGraph(["if True:\n    var('u')", "print(u)"].map((code, i) => ({ id: `c${i}`, code })), { analyze: (code, id) => analyzeCell(code, id, { mode: "sage" }) });
  assert.deepEqual([...g.errors.keys()], []);
  assert.ok(g.parents("c1").has("c0"));
});

test("Sage var() in a block: only what surely ran before shadows var or owns a read; a provider below a reader makes no cycle (Codex on #7565)", () => {
  const sa = (code: string) => {
    const r = analyzeCell(code, "c", { mode: "sage" });
    return { refs: [...r.refs].sort(), injects: [...(r.injects ?? [])].sort() };
  };
  const g = (cells: string[]) => new NotebookGraph(cells.map((code, i) => ({ id: `c${i}`, code })), { analyze: (code, id) => analyzeCell(code, id, { mode: "sage" }) });
  // (1, 5: a var() below its reader that may not run, or calls a shadowed var: the reader above takes what is there)
  for (const c1 of ["print(y)\nif False:\n    var('x')", "print(y)\nfor i in range(1):\n    break\n    var('x')", "print(y)\nif True:\n    var('x')\n    del x",
    "print(y)\nmatch str:\n    case var:\n        var('x')", "print(y)\nif (var := str):\n    var('x')"]) {
    const a = g(["y = x + 1", c1]);
    assert.deepEqual([...a.errors.keys()], [], c1);
    assert.ok(a.parents("c1").has("c0"), c1);
  }
  assert.deepEqual([...g(["var = str", "y = x + 1", "print(y)\nif True:\n    var('x')"]).errors.keys()], []);
  // (5: a var bound by a case capture, a walrus, an except alias or var('var') shadows what runs after it)
  assert.deepEqual(sa("match str:\n    case var:\n        var('x')").injects, []);
  assert.deepEqual(sa("if (var := str):\n    var('x')").injects, []);
  assert.deepEqual(sa("try:\n    pass\nexcept Exception as var:\n    var('x')").injects, []);
  assert.deepEqual(sa("var('var')\nif True:\n    var('x')").injects, ["var"]);
  // (2: a skipped assignment or a bare annotation shadows nothing after its block)
  assert.deepEqual(sa("if False:\n    var = str\nvar('u')").injects, ["u"]);
  assert.deepEqual(sa("try:\n    pass\nexcept Exception:\n    var = str\nvar('u')").injects, ["u"]);
  assert.deepEqual(sa("if True:\n    var: str\nvar('u')").injects, ["u"]);
  assert.deepEqual(sa("var: str\nvar('u')").injects, ["u"]);
  assert.ok(g(["print(u)", "if False:\n    var = str\nvar('u')"]).parents("c0").has("c1"));
  // (3: a read in another branch, a handler or after the block is the earlier provider's)
  assert.ok(sa("if False:\n    var('u')\nelse:\n    print(u)").refs.includes("u"));
  assert.ok(sa("try:\n    var('u')\nexcept Exception:\n    print(u)").refs.includes("u"));
  assert.ok(sa("if c:\n    var('u')\nprint(u)").refs.includes("u"));
  assert.ok(!sa("if c:\n    var('u')\n    if d:\n        print(u)").refs.includes("u"));
  assert.ok(g(["if False:\n    var('u')\nelse:\n    print(u)", "u = 7"]).parents("c0").has("c1"));
  // (4: a case pattern's reads come before its body's var())
  assert.ok(sa("match True:\n    case u.value:\n        var('u')\n        print(u)").refs.includes("u"));
  assert.ok(g(["match True:\n    case u.value:\n        var('u')\n        print(u)", "from types import SimpleNamespace\nu = SimpleNamespace(value=True)"]).parents("c0").has("c1"));
});

test("Sage var() in a block: a private var() there is the cell's own, if var is Sage's as it runs; a var() cell's edge that closes a cycle yields; a := that may not run binds nothing (Codex on #7565, round 2)", () => {
  // (2: a call of var() in a block calls what var is there: in the block, a case, a with, a := or another cell may have
  // bound it)
  for (const code of ["match str:\n    case var:\n        result = var('_u')", "if True:\n    result = var('_u')"]) {
    const tree: any = parse(code, "exec");
    mangleLocals(tree, "abc", { sage: true });
    const st = code.startsWith("match") ? tree.body[0].cases[0].body[0] : tree.body[0].body[0];
    assert.equal(st.value.func.func.attr, "_cell_func", code);
    assert.equal(st.value.func.args[1].id, "var", code);
  }
  const g = (cells: string[]) => new NotebookGraph(cells.map((code, i) => ({ id: `c${i}`, code })), { analyze: (code, id) => analyzeCell(code, id, { mode: "sage" }) });
  // (1: a var() above its reader that it reaches: from the ordinary definition below, no cycle)
  const a = g(["print(y)\nif False:\n    var('u')", "y = u + 1", "u = 7"]);
  assert.deepEqual([...a.errors.keys()], []);
  assert.deepEqual([...a.parents("c1")], ["c2"]);
  assert.ok(a.parents("c0").has("c1"));
  // (the nearest var() above, not reached from the reader, still provides)
  assert.deepEqual([...g(["if True:\n    var('u')", "y = u + 1", "u = 7"]).parents("c1")], ["c0"]);
  // (3: a := in a later operand of and/or, an if-expression's branch or a comprehension may not run)
  const injects = (code: string) => [...(analyzeCell(code, "c", { mode: "sage" }).injects ?? [])];
  assert.deepEqual(injects("if False and (var := str):\n    pass\nvar('u')"), ["u"]);
  assert.deepEqual(injects("if True:\n    x = str if True else (var := str)\n    var('u')"), ["u"]);
  assert.deepEqual(injects("if [(var := s) for s in []]:\n    pass\nif True:\n    var('u')"), ["u"]);
  assert.deepEqual(injects("if (var := str) and False:\n    pass\nvar('u')"), []);
  assert.ok(g(["print(u)", "if False and (var := str):\n    pass\nvar('u')"]).parents("c0").has("c1"));
});

test("Sage var(): a var() or function() call inside a larger expression binds its names too, not in a lambda or comprehension (#5465)", () => {
  const sage = (code: string) => analyzeCell(code, "c", { mode: "sage" });
  assert.deepEqual([...sage("a = 1 + var('u')").defs].sort(), ["a", "u"]);
  assert.deepEqual([...(sage("a = 1 + var('u')").injects ?? [])], ["u"]);
  assert.deepEqual([...sage("print(var('u'))").defs], ["u"]);
  assert.deepEqual([...sage("a = (var('u'), function('f'))").defs].sort(), ["a", "f", "u"]);
  assert.deepEqual([...sage("a: object = 2 * var('u v')").defs].sort(), ["a", "u", "v"]);
  // (shadowed var binds nothing; a lambda's or comprehension's call may never run)
  assert.ok(!sage("var = str.upper\na = 1 + var('u')").defs.has("u"));
  assert.ok(!sage("a = 1 + (lambda: var('u'))()").defs.has("u"));
  assert.ok(!sage("a = [var('u') for i in range(2)]").defs.has("u"));
  // (the reader in another cell runs after it)
  const g = new NotebookGraph(["a = 1 + var('u')", "print(u)"].map((code, i) => ({ id: `c${i}`, code })), { analyze: (code, id) => analyzeCell(code, id, { mode: "sage" }) });
  assert.deepEqual([...g.errors.keys()], []);
  assert.ok(g.parents("c1").has("c0"));
});

test("Sage var() inside an expression: only a call that runs, of Sage's var, with valid names, provides; a read after it is its own (Codex #7564 1-4)", () => {
  const g = (cells: string[]) => new NotebookGraph(cells.map((code, i) => ({ id: `c${i}`, code })), { analyze: (code, id) => analyzeCell(code, id, { mode: "sage" }) });
  const provider = (cells: string[]) => {
    const x = g(cells);
    assert.deepEqual([...x.errors.keys()], [], JSON.stringify(cells));
    return [...x.parents(`c${cells.length - 1}`)];
  };
  // (1: an operand `and`, `or`, `if ... else` or a chained comparison may skip binds nothing; the one that runs does)
  for (const mid of ["a = False and var('u')", "a = True or var('u')", "a = 0 if True else var('u')", "a = 2 < 1 < var('u')", "a = [lambda: var('u')]"]) assert.deepEqual(provider(["u = 42", mid, "print(u)"]), ["c0"], mid);
  for (const mid of ["a = var('u') and 0", "a = 0 if var('u') else 1", "a = var('u') < 1 < 2", "a = 1 < var('u') < 2"]) assert.deepEqual(provider(["u = 42", mid, "print(u)"]), ["c1"], mid);
  // (2: a read after the call in its own statement is the cell's own u: no false cycle; one in its arguments isn't)
  assert.deepEqual(provider(["a = (var('u'), u)", "b = (var('u'), a)", "print(b)"]), ["c1"]);
  assert.ok(!analyzeCell("a = (var('u'), u)", "c", { mode: "sage" }).refs.has("u"));
  assert.ok(analyzeCell("a = (u, var('u'))", "c", { mode: "sage" }).refs.has("u"));
  assert.ok(analyzeCell("a = 1 + var('u', domain=u)", "c", { mode: "sage" }).refs.has("u"));
  // (3: a var bound by a walrus, in the cell or in another cell, isn't Sage's)
  assert.deepEqual(provider(["u = 42", "a = ((var := str.upper), var('u'))", "print(u)"]), ["c0"]);
  assert.ok(!analyzeCell("(var := str.upper)\na = var('u')", "c", { mode: "sage" }).defs.has("u"));
  assert.deepEqual(provider(["u = 42", "var = str.upper", "a = (var('u'),)", "print(u)"]), ["c0"]);
  assert.deepEqual(provider(["u = 42", "var = str.upper", "a = var('u')", "print(u)"]), ["c0"]);
  // (4: a list entry is one name: Sage raises ValueError for 'u v', binding nothing)
  assert.deepEqual(provider(["u = 42", "a = (var(['u v']),)", "print(u)"]), ["c0"]);
  assert.deepEqual(provider(["u = 42", "a = var(['u v'])", "print(u)"]), ["c0"]);
  assert.deepEqual([...analyzeCell("a = (var(['u', 'v']),)", "c", { mode: "sage" }).defs].sort(), ["a", "u", "v"]);
});

test("Sage var() inside an expression: shadowing is per function and from above, a walrus only where it runs, reads in evaluation order (Codex #7564 final 1-5)", () => {
  const g = (cells: string[]) => new NotebookGraph(cells.map((code, i) => ({ id: `c${i}`, code })), { analyze: (code, id) => analyzeCell(code, id, { mode: "sage" }) });
  const provider = (cells: string[], c = cells.length - 1) => {
    const x = g(cells);
    assert.deepEqual([...x.errors.keys()], [], JSON.stringify(cells));
    return [...x.parents(`c${c}`)].sort();
  };
  // (1: a shadowed function leaves var's names; a var the cell defines after its call, below it, shadows nothing)
  assert.deepEqual(provider(["u = 42", "function = str.upper", "a = var('u')\nb = function('f')", "print(u)"]), ["c2"]);
  assert.deepEqual(provider(["a = var('u')\nvar = str.upper", "print(u)"]), ["c0"]);
  assert.deepEqual(provider(["a = var('u')", "print(u)", "var = str.upper"], 1), ["c0"]);
  // (2: a walrus in an operand that is skipped binds nothing; one whose value calls var() calls Sage's)
  assert.deepEqual(provider(["False and (var := str.upper)\na = var('u')", "print(u)"]), ["c0"]);
  assert.deepEqual(provider(["a = (var := var('u'))", "print(u)"]), ["c0"]);
  // (3: a call another cell's var shadows binds nothing: the cell's read of u after it is a read)
  assert.deepEqual(provider(["u = 42", "var = str.upper", "a = (var('u'), u)", "print(a)"], 2), ["c0", "c1"]);
  // (4: a call's *u is evaluated before its keywords)
  assert.deepEqual(provider(["u = [42]", "a = print(end=str(var('u')), *u)", "print(a)"], 1), ["c0"]);
  // (5: a constant's `or`, `and` and `if` run the operand they don't skip)
  for (const mid of ["a = False or var('u')", "a = True and var('u')", "a = var('u') if True else 0", "a = 0 if False else var('u')"]) assert.deepEqual(provider(["u = 42", mid, "print(u)"]), ["c1"], mid);
  assert.deepEqual(provider(["u = 42", "a = None and var('u')", "print(u)"]), ["c0"]);
});

test("Sage var() and function(): a call naming private names is made for its cell, everything around it as written (#5576, #5577, #7616)", () => {
  const cell = (code: string) => { const tree: any = parse(code, "exec"); mangleLocals(tree, "abc", { sage: true }); return tree; };
  for (const code of ["a = var('_u')", "a, _b = var(['_u', 'v'])", "var(('_u',))", "if c:\n    a = [function('_f')]", "def f(): return var('_x')", "function(name='_f')", "var(names)", "var(*names)", "function(f'_{n}')", "var('x', '_y')"]) {
    let made = 0;
    JSON.stringify(cell(code), (key, v) => { if (key === "attr" && v === "_cell_func") made++; return typeof v === "bigint" ? String(v) : v; });
    assert.equal(made, 1, code);
  }
  assert.deepEqual(cell("a = b = var('_u')").body[0].targets.map((t: any) => t.id), ["a", "b"]);
  // (left as written: public names only, or another function's)
  for (const code of ["var('x y')", "var(['x', 'y'], domain='real')", "function('foo', nargs=1)", "SR.var('_x')", "var('__x')", "x.var('_x')", "if c:\n    var('_')"]) assert.deepEqual(cell(code), parse(code, "exec"), code);
  // (an output name, read after a call that binds it, is the cell's; before it, the interpreter's)
  const read = cell("print(_)\nvar('_')\nprint(_)").body;
  assert.deepEqual([read[0].value.args[0].id, read[2].value.args[0].id], ["_", "_cell_abc_"]);
});

// ---- Codex's final round on #5436
test("Sage var(): a reader takes the nearest definition above it, ordinary or var(): no false cycle, the rebinding kept (Codex #5436 final 1, 6)", () => {
  const g = (cells: string[]) => new NotebookGraph(cells.map((code, i) => ({ id: `c${i}`, code })), { analyze: (code, id) => analyzeCell(code, id, { mode: "sage" }) });
  const a = g(["var('u')", "v = u", "a = var('u'); print(v)"]);
  assert.deepEqual([...a.errors.keys()], []);
  assert.deepEqual([...a.parents("c1")], ["c0"]);
  const b = g(["u = 7", "a = var('u')", "print(u)"]);
  assert.deepEqual([...b.errors.keys()], []);
  assert.ok(b.parents("c2").has("c1"), JSON.stringify([...b.parents("c2")]));
});

test("Sage var(): var is shadowed only from the statement that binds it on (Codex #5436 final 2, 3)", () => {
  assert.ok(analyzeCell("var('u'); var = str.upper", "c", { mode: "sage" }).defs.has("u"));
  assert.ok(!analyzeCell("var = str.upper\na = var('u')", "c", { mode: "sage" }).defs.has("u"));
});

test("Octave updates read and define their target without enabling them in MATLAB", () => {
  const analyze = (code: string) => analyzeCell(code, "c", { mode: "matlab", octave: true });
  for (const op of ["+=", "-=", "*=", "/=", ".*=", "./=", "^=", "\\=", ".\\=", ".^=", "&=", "|="]) {
    const a = analyze(`x ${op} y;`);
    assert.deepEqual([sorted(a.defs), sorted(a.refs)], [["x"], ["x", "y"]], op);
  }
  for (const code of ["++x;", "x++;", "--x;", "x--;", "x(1)++;", "x.f += 1;"]) {
    const a = analyze(code);
    assert.deepEqual([sorted(a.defs), sorted(a.refs)], [["x"], ["x"]], code);
  }
  const local = analyze("x+1; function y=f(x); x++; y=x; endfunction");
  assert.deepEqual(sorted(local.defs), ["f"]);
  assert.throws(() => analyzeCell("x+=1;", "c", { mode: "matlab" }));
});

test("Octave writes the parsed base and separately reads index and field expressions", () => {
  for (const [code, writes, reads] of [
    ["st.(f)+=d;", "st", "d f st"],
    ["y=++(k)+n;", "k y", "k n"],
    ["x=2*++x;", "x", "x"],
    ["ar=[1 ++g];", "ar g", "g"],
    ["ar={n ++g};", "ar g", "g n"],
    ["s.(f)(i)++;", "s", "f i s"],
    ["a{i++}.(f)+=d;", "a i", "a d f i"],
    ["x+=y+=n;", "x y", "n x y"],
    ["h=@(x) ++x;", "h", ""],
    ["h=@(n) x+++n;", "h", "x"],
    ["h=@(x) (x+=2);", "h", ""],
  ]) {
    const a = analyzeCell(code, "c", { mode: "matlab", octave: true });
    assert.deepEqual([sorted(a.defs).join(" "), sorted(a.refs).join(" ")], [writes, reads], code);
  }
});
