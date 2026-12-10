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

test("Sage var() in a block: a private var() there is left as it is, var maybe bound otherwise; a var() cell's edge that closes a cycle yields; a := that may not run binds nothing (Codex on #7565, round 2)", () => {
  // (2: a call of var() in a block isn't rewritten to SR.var: in the block, a case, a with, a := or another cell may
  // have bound var)
  for (const code of ["match str:\n    case var:\n        result = var('_u')", "if True:\n    result = var('_u')"]) {
    const tree: any = parse(code, "exec");
    mangleLocals(tree, "abc", { sage: true });
    const st = code.startsWith("match") ? tree.body[0].cases[0].body[0] : tree.body[0].body[0];
    assert.equal(st.value.func._type, "Name", code);
    assert.equal(st.value.func.id, "var", code);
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
