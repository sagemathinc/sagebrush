import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyzeCell, ImportStarError, mangleLocals } from "../src/dataflow";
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
  let n = 0, bare = 0, unevaluated = 0;
  // (an annotation alone, `x: int`, binds nothing: marimo counts it as a
  // definition, we do not, REACT-44C5-1)
  const annotated = (code: string) => new Set<string>((parse(code, "exec") as any).body.filter((st: any) => st._type === "AnnAssign" && !st.value && st.target._type === "Name").map((st: any) => st.target.id));
  for (const c of oracle.cases) {
    if (c.error) continue;
    const a = analyzeCell(c.code, "c1");
    const missing = (c.defs ?? []).filter((d) => !a.defs.has(d));
    const only = missing.length ? missing.filter((d) => annotated(c.code).has(d)) : [];
    if (only.length) bare++;
    assert.deepEqual([sorted(a.defs), sorted(a.deleted)], [(c.defs ?? []).filter((d) => !only.includes(d)), c.deleted], c.code);
    const extra = sorted(a.refs).filter((r) => !(c.refs ?? []).includes(r));
    // (marimo counts names in annotations Python never evaluates, in a
    // function or of a target that is not a simple name: we do not, REACT-3A97-1)
    const lost = (c.refs ?? []).filter((r) => !a.refs.has(r));
    if (lost.length) {
      unevaluated++;
      const inAnnotations = new Set<string>();
      const scan = (n: any, inAnn: boolean): void => {
        if (!n || typeof n !== "object") return;
        if (Array.isArray(n)) return n.forEach((x) => scan(x, inAnn));
        if (n._type === "Name" && inAnn) inAnnotations.add(n.id);
        for (const k of Object.keys(n)) if (k !== "_type") scan(n[k], inAnn || (n._type === "AnnAssign" && k === "annotation"));
      };
      scan(parse(c.code, "exec"), false);
      assert.deepEqual(lost.filter((r) => !inAnnotations.has(r)), [], c.code);
    }
    assert.deepEqual(extra.filter((r) => !a.defs.has(r)), [], c.code);
    if (extra.length) n++;
  }
  assert.equal(n, 25);
  assert.equal(bare, 22);
  assert.equal(unevaluated, 2);
  // a class's names are not seen from the bodies inside it; defaults and the
  // first iterable are evaluated in it; `del` in a class body; `x += 1`
  const refs = (code: string) => sorted(analyzeCell(code).refs);
  assert.deepEqual(refs("class D:\n    x = 1\n    y = (lambda: x)()"), ["x"]);
  assert.deepEqual(refs("class D:\n    x = 1\n    ys = [x for i in range(2)]"), ["range", "x"]);
  assert.deepEqual(refs("class D:\n    x = [1]\n    ys = [i for i in x]"), []);
  assert.deepEqual(refs("class D:\n    x = 1\n    def m(self, p=x):\n        return x"), ["x"]);
  assert.deepEqual(refs("class D:\n    def m(self, p=y):\n        return p\n    y = 5"), ["y"]);
  assert.deepEqual(refs("class D:\n    z = 1\n    del z\n    a = z"), ["z"]);
  assert.deepEqual(refs("class A[T]:\n    def hello(self, x: T) -> T:\n        T"), []);
  assert.deepEqual(refs("y += 4"), ["y"]);
  // (a function at the top level may be called before the definition below it)
  assert.deepEqual(refs("def f():\n    return x\nx = 0"), ["x"]);
  assert.deepEqual(refs("def f():\n    def g():\n        return x\n    x = 0"), []);
  assert.deepEqual(refs("def g():\n    global h\n    h = 1"), []);
  assert.deepEqual([...(analyzeCell("try:\n    1 // 0\nexcept ZeroDivisionError as x:\n    pass").unbinds ?? [])], ["x"]);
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

test("Sage var(): names of any script define; a private one with keywords is the cell's own", () => {
  assert.ok(analyzeCell("var('α')", "c", { mode: "sage" }).defs.has("α"));
  assert.ok(analyzeCell("var('α β', domain='real')", "c", { mode: "sage" }).defs.has("β"));
  for (const code of ["var('_x', domain='real')", "var('_x', latex_name='t')"]) {
    const tree: any = parse(code, "exec");
    mangleLocals(tree, "abc", { sage: true });
    const st = tree.body[0];
    assert.equal(st._type, "Assign");
    assert.equal(st.targets[0].id, "_cell_abc_x");
    assert.equal(st.value.func.attr, "var");
    assert.equal(st.value.keywords.length, 1);
  }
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


test("ours: the reads, definitions and unbindings CPython's evaluation order and scopes give (audit B1299, 7-19)", () => {
  // (each as CPython 3.14's symtable and a run of the cell give them: a read missed would let the notebook run the
  // cell before the one that defines the name, or not rerun it when that changes)
  const a = (code: string) => {
    const r = analyzeCell(code, "c");
    const s = (x?: Set<string> | Map<string, string>) => [...(x ?? [])].map((v) => (Array.isArray(v) ? v.join(":") : v)).sort().join(",");
    return `D=${s(r.defs)} R=${s(r.refs)} unbinds=${s(r.unbinds)} imports=${s(r.imports)} outputs=${s(r.outputs)}`;
  };
  const cases: [string, string][] = [
    // 7: a declaration reads nothing; the augmented assignment after it reads the module's x when f is called
    ["def f():\n    global x\n    x += 1\nf()", "D=f,x R=x unbinds= imports= outputs="],
    ["global x", "D= R= unbinds= imports= outputs="],
    // 8: the target is read before the value is evaluated
    ["x += (x := 1)", "D=x R=x unbinds= imports= outputs="],
    // 9: decorators, then the positional defaults, then the keyword-only ones
    ["def f(a=x, *, b=(x:=1)): pass", "D=f,x R=x unbinds= imports= outputs="],
    ["@d\ndef f(a=(d := lambda f: f)): pass", "D=d,f R=d unbinds= imports= outputs="],
    // 10: a display's key, then its value; a comprehension's key before its value
    ["d = {0: x, (x := 1): 2}", "D=d,x R=x unbinds= imports= outputs="],
    ["d = {x: (x := i) for i in [1]}", "D=d,x R=x unbinds= imports= outputs="],
    // 11: the pattern reads before its capture binds
    ["match 7:\n    case x.real as x: pass", "D=x R=x unbinds= imports= outputs="],
    ["match {}:\n    case {r.k: 1, **r}: pass", "D=r R=r unbinds= imports= outputs="],
    // 12: a comprehension in a default binds in the scope evaluating it
    ["def f(a=[(x := i) for i in [1]]): pass", "D=f,x R= unbinds= imports= outputs="],
    // 13: a binding that may not run leaves the previous value readable; one on every path that goes on does not
    ["if b: x = 1\ny = x", "D=x,y R=b,x unbinds= imports= outputs="],
    ["for i in []: x = 1\ny = x", "D=i,x,y R=x unbinds= imports= outputs="],
    ["match 1:\n    case 2: x = 1\ny = x", "D=x,y R=x unbinds= imports= outputs="],
    ["b and (x := 1)\ny = x", "D=x,y R=b,x unbinds= imports= outputs="],
    ["if c:\n    x = 1\nelse:\n    x = 2\ny = x", "D=x,y R=c unbinds= imports= outputs="],
    ["if c:\n    k = 1\nelse:\n    raise ValueError\nz = k", "D=k,z R=ValueError,c unbinds= imports= outputs="],
    ["try:\n    import numpy as np\nexcept ImportError:\n    np = None\nz = np", "D=np,z R=ImportError unbinds= imports= outputs="],
    ["match v:\n    case 1:\n        x = 1\n    case _:\n        x = 2\ny = x", "D=x,y R=v unbinds= imports= outputs="],
    ["for i in range(3):\n    x = i\n    y = x", "D=i,x,y R=range unbinds= imports= outputs="],
    ["def f():\n    if c:\n        x = 1\n    return x", "D=f R=c unbinds= imports= outputs="],
    ["x = 1\nif False:\n    x = 2\ndel x", "D=x R= unbinds= imports= outputs="],
    // 14: a class body's own name read before it binds it is the module's, not the enclosing function's
    ["def f():\n    x = 0\n    class C:\n        y = x\n        x = 1\n    return C.y\ny = f()", "D=f,y R=x unbinds= imports= outputs="],
    // 15: an annotation never sees the parameters
    ["def f(x: x): pass\ny = f.__annotations__", "D=f,y R=x unbinds= imports= outputs="],
    // 16: the handler's type is read before its name is bound; a function's `global` handler name unbinds it
    ["try: raise ValueError()\nexcept E as E: pass", "D= R=E,ValueError unbinds=E imports= outputs="],
    ["def g():\n    global x\n    try: raise ValueError()\n    except ValueError as x: pass\ng()", "D=g R=ValueError unbinds=x imports= outputs="],
    // 17: a class's x unbound by its handler: a later read may be the module's
    ["class C:\n    x = 0\n    try: raise ValueError()\n    except ValueError as x: pass\n    y = x", "D=C R=ValueError,x unbinds= imports= outputs="],
    // 18: an import rebound by a comprehension's `:=` is no longer the import
    ["import math as x\n[(x := i) for i in [1]]", "D=x R= unbinds= imports= outputs="],
    // 19: a method's `_` is the output history, not the class's `_`
    ["class C:\n    _ = 1\n    def f(self): return _\ny = C().f()", "D=C,y R= unbinds= imports= outputs=_"],
    // (review of fe2069cf: what CPython reads, and what it does not)
    ["def f():\n    x = 1\n    def g():\n        global x\n        return x\n    return g()\nprint(f())", "D=f R=print,x unbinds= imports= outputs="],
    ["def f(a=[(x := i) for i in items]): pass\nprint(x)", "D=f,x R=items,print,x unbinds= imports= outputs="],
    ["class C:\n    if flag:\n        x = 1\n        result = x", "D=C R=flag unbinds= imports= outputs="],
    ["class C:\n    if flag and (x := 1): result = x", "D=C R=flag unbinds= imports= outputs="],
    ["class C:\n    x = 1\n    try: raise TypeError\n    except ValueError as x: pass\n    except TypeError: result = x", "D=C R=TypeError,ValueError unbinds= imports= outputs="],
    ["class C:\n    x = 1\n    try: raise TypeError\n    except TypeError as x: raise\n    result = x", "D=C R=TypeError unbinds= imports= outputs="],
    ["class C:\n    match 7:\n        case 0 | _: x = 1\n    result = x", "D=C R= unbinds= imports= outputs="],
    ["class C:\n    for i in []: pass\n    else: x = 1\n    result = x", "D=C R= unbinds= imports= outputs="],
    ["class C:\n    if c: x = 1\n    else:\n        if d: raise A\n        else: raise B\n    result = x", "D=C R=A,B,c,d unbinds= imports= outputs="],
    ["class C:\n    match 7:\n        case x if False: pass\n        case _: result = x", "D=C R= unbinds= imports= outputs="],
    ["from __future__ import annotations\ndef f(x: x): pass", "D=annotations,f R= unbinds= imports=annotations:__future__:annotations outputs="],
    ["class C:\n    def f(self, x: x): pass\n    x = int", "D=C R=int unbinds= imports= outputs="],
    ["def f(a=(x := 1)) -> x: pass", "D=f,x R= unbinds= imports= outputs="],
    ["def cleanup():\n    global x\n    try: raise ValueError\n    except ValueError as x: pass", "D=cleanup R=ValueError unbinds= imports= outputs="],
    ["class C[_T]:\n    def f(self): return _T", "D=C R= unbinds= imports= outputs="],
    ["match (2, 7):\n    case (x, x.real): y = x\n    case _: y = -1", "D=x,y R=x unbinds= imports= outputs="],
    ["if flag:\n    def x(): return 1\ny = x()", "D=x,y R=flag,x unbinds= imports= outputs="],
    ["class C:\n    if flag:\n        x = 1\n        del x\n    else: x = 2\n    result = x", "D=C R=flag,x unbinds= imports= outputs="],
    ["a[i] += (i := 1)", "D=i R=a,i unbinds= imports= outputs="],
    ["def f():\n    x = 1\n    class C:\n        x += 1\n    return C.x\ny = f()", "D=f,y R=x unbinds= imports= outputs="],
  ];
  assert.deepEqual(cases.map(([c]) => a(c)), cases.map(([, want]) => want));
});
