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
  assert.equal(n, 23);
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
  // (f(t) = t^2 is preparsed to __tmp__ = var("t"); f = ...: t is defined, and not a reference)
  assert.deepEqual(sa("f(t) = t^2").defs, ["__tmp__", "f", "t"]);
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


test("an analysis crosses to the page (the analyzer worker's messages) with every field: unbinds, mayShow (B1301 #6)", () => {
  for (const code of ["x = 5", "try:\n    1 // 0\nexcept ZeroDivisionError as x:\n    pass", "v.append(1)\nimport numpy as np\n_", "x", "del y"]) {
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

test("Sage var(): an assigned private var() binds the cell's own name too (Codex #5436 8)", () => {
  const tree: any = parse("a = var('_u')", "exec");
  mangleLocals(tree, "abc", { sage: true });
  const st = tree.body[0];
  assert.equal(st._type, "Assign");
  assert.deepEqual(st.targets.map((t: any) => t.id), ["a", "_cell_abc_u"]);
  assert.equal(st.value.func.attr, "var");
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

test("Sage var(): var is shadowed only from the statement that binds it on, in the analysis and the private rewrite (Codex #5436 final 2, 3)", () => {
  assert.ok(analyzeCell("var('u'); var = str.upper", "c", { mode: "sage" }).defs.has("u"));
  assert.ok(!analyzeCell("var = str.upper\na = var('u')", "c", { mode: "sage" }).defs.has("u"));
  const tree: any = parse("var = str.upper\na = var('_u')", "exec");
  mangleLocals(tree, "abc", { sage: true });
  assert.equal(tree.body[1].value.func._type, "Name");
});

test("Sage var(): an annotated private var() keeps its annotation (Codex #5436 final 5)", () => {
  const tree: any = parse("a: str = var('_u')", "exec");
  mangleLocals(tree, "abc", { sage: true });
  assert.ok(tree.body.some((st: any) => st._type === "AnnAssign" && st.target.id === "a" && st.annotation.id === "str"), JSON.stringify(tree.body.map((s: any) => s._type)));
  assert.ok(tree.body.some((st: any) => st._type === "Assign" && st.targets.some((t: any) => t.id === "_cell_abc_u")));
});
