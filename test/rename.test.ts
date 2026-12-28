import test from "node:test";
import assert from "node:assert/strict";
import { renameInCell, renameRedefinitions, takeInitLines, forwardRefers, restoreDefNames } from "../src/rename";
import { parse } from "../pyparse/src/index";
import { analyzeCell } from "../src/dataflow";
import { spawnSync } from "node:child_process";

// src/rename.ts: renaming a global in cells, for the fix of multiple definitions.

test("renaming a global, with Python's scoping", () => {
  assert.equal(renameInCell("x = x + 1\nprint(x)", "x", "x_2", { from: "definition" }), "x_2 = x + 1\nprint(x_2)");
  assert.equal(renameInCell("print(x)\nx = 1\ny = x", "x", "x_2", { from: "definition" }), "print(x)\nx_2 = 1\ny = x_2");
  // locals, parameters, comprehensions, attributes and keyword arguments are not the global
  assert.equal(
    renameInCell("def f(x):\n    return x\ndef g():\n    x = 2\n    return x\ndef h():\n    return x\nz = [x for x in range(3)]\nw = [x + i for i in range(3)]\no.x = f(x=x)", "x", "x_2"),
    "def f(x):\n    return x\ndef g():\n    x = 2\n    return x\ndef h():\n    return x_2\nz = [x for x in range(3)]\nw = [x_2 + i for i in range(3)]\no.x = f(x=x_2)",
  );
  // global in a function; def, class and import names; strings and comments are not touched
  assert.equal(renameInCell("def f():\n    global x\n    x = 1\nprint('x', x)  # x", "x", "y"), "def f():\n    global y\n    y = 1\nprint('x', y)  # x");
  assert.equal(renameInCell("def x(): pass\nclass x: pass\nimport numpy as x\nfrom m import x\nimport x", "x", "x_2"), "def x_2(): pass\nclass x_2: pass\nimport numpy as x_2\nfrom m import x as x_2\nimport x as x_2");
  assert.equal(renameInCell("import x.y", "x", "x_2"), null);
  // non-ASCII before the name
  assert.equal(renameInCell("s = 'é'; x = 1", "x", "x_2"), "s = 'é'; x_2 = 1");
});

test("Sage cells are renamed through the preparser", () => {
  assert.equal(renameInCell("x = 2^3\nprint(x/2)", "x", "x_2", { mode: "sage" }), "x_2 = 2^3\nprint(x_2/2)");
  assert.equal(renameInCell("x = x^2 + 1", "x", "x_2", { mode: "sage", from: "definition" }), "x_2 = x^2 + 1");
  assert.equal(renameInCell("x := 1;", "x", "y", { mode: "magma" }), null);
});

test("Sage cells: names read in f-string fields are renamed as in Python (#5499)", () => {
  const codes = ["x=1", "x=2", 'print(f"{x}")'];
  const cells = codes.map((code, i) => { const a = analyzeCell(code, "c", { mode: "sage" }); return { id: `c${i}`, code, defines: a.defs.has("x"), reads: a.refs.has("x") }; });
  assert.deepEqual(Object.fromEntries(renameRedefinitions(cells, "x", new Set(["x"]), "sage")!), { c1: "x_2=2", c2: 'print(f"{x_2}")' });
  // (fields with a conversion, a spec and nested fields, `{{` as text, PEP 701's nested quotes, prefixes, triple
  // quotes, t-strings, \N{...}; a spec's text, a keyword argument and a plain string are not the name)
  for (const [code, want] of [
    ['y = f"{x}"', 'y = f"{x2}"'],
    ['print(f"{x+1}")', 'print(f"{x2+1}")'],
    ['y = f"{x!r:>{x}}"', 'y = f"{x2!r:>{x2}}"'],
    ['y = f"{{x}} {x}"', 'y = f"{{x}} {x2}"'],
    ['print(f"{d["x"], x}")', 'print(f"{d["x"], x2}")'],
    ["print(f'{x:{x}.{x}}', Rf\"\\{x}\", F'''{x}''')", "print(f'{x2:{x2}.{x2}}', Rf\"\\{x2}\", F'''{x2}''')"],
    ['print(t"{x}", f"\\N{DIGIT ONE}{x}")', 'print(t"{x2}", f"\\N{DIGIT ONE}{x2}")'],
    ['print(f"{v:x} {f(x=1)} { {1: x}[1] }", "{x}", 0x1)', 'print(f"{v:x} {f(x=1)} { {1: x2}[1] }", "{x}", 0x1)'],
  ]) {
    assert.equal(renameInCell(code, "x", "x2", { mode: "sage" }), want, code);
    assert.equal(renameInCell(code, "x", "x2", { mode: "python" }), want, code);
  }
});

test("#5499 review: Sage ranges, lines inside a triple-quoted string, escapes in a spec, many fields, `{x=}` labels", () => {
  const P = "\u02b9";
  const sage = (codes: string[], name: string) => {
    const cells = codes.map((code, i) => { const a = analyzeCell(code, "c", { mode: "sage" }); return { id: `c${i}`, code, defines: a.defs.has(name), reads: a.refs.has(name) }; });
    const r = renameRedefinitions(cells, name, new Set([name]), "sage", P);
    return r && r.get("c2");
  };
  // 1: a range's end, `[1..r]` (preparsed to ellipsis_range(1,Ellipsis,r)), with or without an f-string, and in a field
  assert.equal(sage(["r=1", "r=2", 'print([1..r], f"{r}")'], "r"), `print([1..r${P}2], f"{r${P}2}")`);
  assert.equal(sage(["r=1", "r=2", 'print(f"{[1..r]}")'], "r"), `print(f"{[1..r${P}2]}")`);
  assert.equal(sage(["j=1", "j=2", "print([1..j])"], "j"), `print([1..j${P}2])`);
  // 3: a line starting inside a triple-quoted string; and a `#` in one, which is text
  assert.equal(sage(["g=1", "g=2", 'print("""a\nb""", f"{g}")'], "g"), `print("""a\nb""", f"{g${P}2}")`);
  assert.equal(sage(["m=1", "m=2", 'print(f"""first\n# total: {m}\n""")'], "m"), `print(f"""first\n# total: {m${P}2}\n""")`);
  // 4: an escaped quote in a format spec is text, not the string's end
  assert.equal(sage(["u=1", "u=2", `print(f"{'a':\\">4} # {u}")`], "u"), `print(f"{'a':\\">4} # {u${P}2}")`);
  // 5: 4,000 fields on a line, in linear time
  const t0 = Date.now();
  assert.equal(sage(["x=1", "x=2", `print(f"${"{x}".repeat(4000)}")`], "x"), `print(f"${`{x${P}2}`.repeat(4000)}")`);
  assert.ok(Date.now() - t0 < 5000, `${Date.now() - t0} ms`);
  // 2: a `{x=}` label joined to the text before it shows the name as written
  const tree = parse(`print(f"value{v${P}2=}", f"{v${P}2=}", f"a{v${P}2 = !r:>3}", f"{v${P}23=}")`, "exec");
  restoreDefNames(tree, { [`v${P}2`]: "v", [`v${P}23`]: "v" });
  assert.deepEqual(tree.body[0].value.args.map((a: any) => a.values[0].value), ["valuev=", "v=", "av = ", "v="]);
});

test("#5499 review 2: text that only contains an internal name is kept; a backslash before a field's `}` in a spec", () => {
  const P = "\u02b9";
  // 1: only a `{x=}` label (the text's end inside the next field, by position) is written back; text before it, and
  // text that is not a label (`ampʹ2`, `ampʹ2={pʹ2!r}`, which parses as `{pʹ2=}` does), is kept
  const tree = parse(`print(f"amp${P}2", f"amp${P}2{p${P}2=}", f"amp${P}2={p${P}2!r}", f"""x\nval{p${P}2=}""", t"amp{p${P}2=}")`, "exec");
  restoreDefNames(tree, { [`p${P}2`]: "p" });
  assert.deepEqual(tree.body[0].value.args.map((a: any) => a.values[0].value), [`amp${P}2`, `amp${P}2p=`, `amp${P}2=`, "x\nvalp=", "ampp="]);
  // 2: `\}` in a raw format spec is a backslash and the field's end (the non-raw one is the parser's error, base too)
  const cells = (codes: string[]) => codes.map((code, i) => { const a = analyzeCell(code, "c", { mode: "sage" }); return { id: `c${i}`, code, defines: a.defs.has("d"), reads: a.refs.has("d") }; });
  for (const r of ["rf", "Rf", "fr"]) {
    const code = `from datetime import date\nprint(${r}"{date(2026, 1, 1):%Y\\}{{it's}}", d)`;
    assert.equal(renameRedefinitions(cells(["d = 1", "d = 2", code]), "d", new Set(["d"]), "sage", P)?.get("c2"), code.replace(/d\)$/, `d${P}2)`));
  }
});

test("a notebook in Jupyter's order: each later definition gets a new name", () => {
  const codes = ["x = 1", "print(x)", "x = x + 1", "print(x)", "x = x * 10", "y = x"];
  const cells = codes.map((code, i) => { const a = analyzeCell(code); return { id: `c${i}`, code, defines: a.defs.has("x"), reads: a.refs.has("x") }; });
  const r = renameRedefinitions(cells, "x", new Set(["x", "y", "x_2"]));
  assert.deepEqual(Object.fromEntries(r!), { c2: "x_3 = x + 1", c3: "print(x_3)", c4: "x_4 = x_3 * 10", c5: "y = x_4" });
});

test("page-order scoping's names (x\u02b92), and Sage chains", () => {
  const codes = ["x = 1", "x = x + 1", "x = x * 10", "print(x)"];
  const cells = codes.map((code, i) => { const a = analyzeCell(code); return { id: `c${i}`, code, defines: a.defs.has("x"), reads: a.refs.has("x") }; });
  assert.deepEqual(Object.fromEntries(renameRedefinitions(cells, "x", new Set(["x"]), "python", "\u02b9")!), { c1: "x\u02b92 = x + 1", c2: "x\u02b93 = x\u02b92 * 10", c3: "print(x\u02b93)" });
  const sage = ["R.<x> = QQ[]", "x = var('x')", "f = x^2 + 1/2\nx = 3"].map((code, i) => { const a = analyzeCell(code, "c", { mode: "sage" }); return { id: `c${i}`, code, defines: a.defs.has("x"), reads: a.refs.has("x") }; });
  assert.deepEqual(Object.fromEntries(renameRedefinitions(sage, "x", new Set(["x"]), "sage", "\u02b9")!), { c1: "x\u02b92 = SR.var('x')", c2: "f = x\u02b92^2 + 1/2\nx\u02b93 = 3" });
});

test("a Sage cell defining x by var('x') alone", () => {
  const codes = ["x = polygen(QQ)", "var('x')\nprint(x^2)", "print(x)"];
  const cells = codes.map((code, i) => { const a = analyzeCell(code, "c", { mode: "sage" }); return { id: `c${i}`, code, defines: a.defs.has("x"), reads: a.refs.has("x") }; });
  assert.deepEqual(Object.fromEntries(renameRedefinitions(cells, "x", new Set(["x"]), "sage", "\u02b9")!), { c1: 'x\u02b92 = SR.var("x")\nprint(x\u02b92^2)', c2: "print(x\u02b92)" });
});

test("Sage's K.<a> = ... (the preparser adds an occurrence of K)", () => {
  const codes = ["K.<a> = NumberField(x^3 - 11)\nK, K.discriminant()", "K.<a> = NumberField(x^7 - 11)\nK, K.discriminant(), a^7", "K", "print(a, K.degree())"];
  const cells = (name: string) => codes.map((code, i) => { const an = analyzeCell(code, "c", { mode: "sage" }); return { id: `c${i}`, code, defines: an.defs.has(name), reads: an.refs.has(name) }; });
  assert.deepEqual(Object.fromEntries(renameRedefinitions(cells("K"), "K", new Set(["K", "a"]), "sage", "\u02b9")!), {
    c1: "K\u02b92.<a> = NumberField(x^7 - 11)\nK\u02b92, K\u02b92.discriminant(), a^7", c2: "K\u02b92", c3: "print(a, K\u02b92.degree())",
  });
  assert.deepEqual(Object.fromEntries(renameRedefinitions(cells("a"), "a", new Set(["K", "a"]), "sage", "\u02b9")!), {
    c1: "K.<a\u02b92> = NumberField(x^7 - 11)\nK, K.discriminant(), a\u02b92^7", c3: "print(a\u02b92, K.degree())",
  });
  // a keyword argument is not the name
  assert.equal(renameInCell("K = 1\nf(K=K)", "K", "K2", { mode: "sage" }), "K2 = 1\nf(K=K2)");
});

test("review cases: compound statements, class attributes, x += 1, Sage var (REACT-F6, F7)", () => {
  const q = (codes: string[], name: string, mode: "python" | "sage" = "python") => {
    const cells = codes.map((code, i) => { const a = analyzeCell(code, "c", { mode }); return { id: `c${i}`, code, defines: a.defs.has(name), reads: a.refs.has(name) }; });
    const r = renameRedefinitions(cells, name, new Set([name]), mode, "\u02b9");
    return r && Object.fromEntries(r);
  };
  // the loop's body reads the loop's x; the iterable reads the old one
  assert.deepEqual(q(["x = 10", "for x in [2, 3]:\n    print(x)", "print(x)"], "x"), { c1: "for x\u02b92 in [2, 3]:\n    print(x\u02b92)", c2: "print(x\u02b92)" });
  assert.deepEqual(q(["x = 10", "for x in [x, 3]:\n    print(x)"], "x"), { c1: "for x\u02b92 in [x, 3]:\n    print(x\u02b92)" });
  assert.deepEqual(q(["x = 10", "if True:\n    x = 2\n    print(x)"], "x"), { c1: "if True:\n    x\u02b92 = 2\n    print(x\u02b92)" });
  // a use in a loop before the definition in that loop, a loop that may not
  // run: the new name starts as the previous value and every occurrence is
  // the new name (before William's decision of October 12: refused)
  assert.deepEqual(q(["x = 10", "while x < 20:\n    x = x + 1"], "x"), { c1: "if 'x' in (lambda: 0).__globals__ or 'x' in (lambda: 0).__builtins__: xʹ2 = (lambda: x)()  # page-order scoping\nwhile xʹ2 < 20:\n    xʹ2 = xʹ2 + 1" });
  // methods do not see class attributes
  assert.deepEqual(q(["x = 1", "x = 2\nclass C:\n    x = 100\n    def f(self):\n        return x", "print(C().f(), x)"], "x"), {
    c1: "x\u02b92 = 2\nclass C:\n    x = 100\n    def f(self):\n        return x\u02b92", c2: "print(C().f(), x\u02b92)",
  });
  // x += 1: the new x starts from the old one
  assert.deepEqual(q(["x = 1", "x += 1", "print(x)"], "x"), { c1: "x\u02b92 = x; x\u02b92 += 1", c2: "print(x\u02b92)" });
  // var('x,') gives a tuple of one
  assert.equal(q(["x = 1", "x = 2\nvar('x,')\nprint(x)"], "x", "sage")?.c1, "x\u02b92 = 2\nx\u02b92, = SR.var('x,')\nprint(x\u02b92)");
  // Windows line ends: renamed as with Unix ones (#6408)
  for (const c of ["x=var('x')\nvar('x')", "x = (var('x')) # a note\nvar('x')\nx + 1", "x = 2\nx"]) {
    const lf = q(["x=1", c, "print(x)"], "x", "sage");
    assert.ok(lf?.c1);
    assert.deepEqual(q(["x=1", c.replaceAll("\n", "\r\n"), "print(x)"], "x", "sage"), { ...lf, c1: lf.c1.replaceAll("\n", "\r\n") });
  }
  // Sage: x = var('x') redefining x does not set the first x
  assert.deepEqual(q(["x = 123", "print(x)", "x = var('x')", "print(x)"], "x", "sage"), { c2: "x\u02b92 = SR.var('x')", c3: "print(x\u02b92)" });
});

test("Sage cells with names of other scripts are renamed", () => {
  const codes = ["\u03b1 = 1", "\u03b1 = \u03b1 + 1", "print(\u03b1^2)"];
  const cells = codes.map((code, i) => { const a = analyzeCell(code, "c", { mode: "sage" }); return { id: `c${i}`, code, defines: a.defs.has("\u03b1"), reads: a.refs.has("\u03b1") }; });
  assert.deepEqual(Object.fromEntries(renameRedefinitions(cells, "\u03b1", new Set(["\u03b1"]), "sage", "\u02b9")!), { c1: "\u03b1\u02b92 = \u03b1 + 1", c2: "print(\u03b1\u02b92^2)" });
});

test("second review: method defaults, global in a function, var in strings", () => {
  const q = (codes: string[], name: string, mode: "python" | "sage" = "python") => {
    const cells = codes.map((code, i) => { const a = analyzeCell(code, "c", { mode }); return { id: `c${i}`, code, defines: a.defs.has(name), reads: a.refs.has(name) }; });
    const r = renameRedefinitions(cells, name, new Set([name]), mode, "\u02b9");
    return r && Object.fromEntries(r);
  };
  // a method's default is evaluated in the class body (its x); the method's body sees the module's
  assert.deepEqual(q(["x = 1", "print(x)", "x = 2\nclass C:\n    x = 100\n    def f(self, a=x):\n        return a, x", "print(C().f(), x)"], "x"), {
    c2: "x\u02b92 = 2\nclass C:\n    x = 100\n    def f(self, a=x):\n        return a, x\u02b92", c3: "print(C().f(), x\u02b92)",
  });
  // global x and the assignment it declares get the same name
  assert.deepEqual(q(["x = 1", "def f():\n    global x\n    x = 2\nf()", "print(x)"], "x"), { c1: "def f():\n    global x\u02b92\n    x\u02b92 = 2\nf()", c2: "print(x\u02b92)" });
  // var in a string is a string
  assert.deepEqual(q(["x = 1", "print(x)", "x = 2\nprint(\"var('x')\")", "print(x)"], "x", "sage"), { c2: "x\u02b92 = 2\nprint(\"var('x')\")", c3: "print(x\u02b92)" });
});

test("third review: class bodies in execution order, nested classes, multi-line strings", () => {
  const q = (codes: string[], name: string, mode: "python" | "sage" = "python") => {
    const cells = codes.map((code, i) => { const a = analyzeCell(code, "c", { mode }); return { id: `c${i}`, code, defines: a.defs.has(name), reads: a.refs.has(name) }; });
    const r = renameRedefinitions(cells, name, new Set([name]), mode, "\u02b9");
    return r && Object.fromEntries(r);
  };
  // a default evaluated before the class assigns x reads the module's x
  assert.deepEqual(q(["x = 1", "print(x)", "x = 2\nclass C:\n    def f(self, a=x):\n        return a\n    x = 100", "print(C().f(), x)"], "x"), {
    c2: "x\u02b92 = 2\nclass C:\n    def f(self, a=x\u02b92):\n        return a\n    x = 100", c3: "print(C().f(), x\u02b92)",
  });
  // a nested class's method sees the module's x, not the nested class's attribute
  assert.deepEqual(q(["x = 1", "print(x)", "x = 2\nclass C:\n    class D:\n        x = 100\n        def f(self):\n            return x", "print(C.D().f(), x)"], "x"), {
    c2: "x\u02b92 = 2\nclass C:\n    class D:\n        x = 100\n        def f(self):\n            return x\u02b92", c3: "print(C.D().f(), x\u02b92)",
  });
  // var('x') inside a triple-quoted string spanning lines is text
  assert.deepEqual(q(["x = 1", "print(x)", 'x = 2\nprint("""hello\nvar(\'x\')\nbye""")', "print(x)"], "x", "sage"), {
    c2: 'x\u02b92 = 2\nprint("""hello\nvar(\'x\')\nbye""")', c3: "print(x\u02b92)",
  });
});

test("fourth review: class bodies through compound statements and nested scopes, Sage var keywords", () => {
  const q = (codes: string[], name: string, mode: "python" | "sage" = "python") => {
    const cells = codes.map((code, i) => { const a = analyzeCell(code, "c", { mode }); return { id: `c${i}`, code, defines: a.defs.has(name), reads: a.refs.has(name) }; });
    const r = renameRedefinitions(cells, name, new Set([name]), mode, "\u02b9");
    return r && Object.fromEntries(r);
  };
  const S = "x\u02b92";
  // after `del x` the class body reads the module's x again
  assert.deepEqual(q(["x=1", "print(x)", "x=2\nclass C:\n    x=100\n    del x\n    y=x", "print(C.y,x)"], "x"), { c2: `${S}=2\nclass C:\n    x=100\n    del x\n    y=${S}`, c3: `print(C.y,${S})` });
  // a binding inside an if is seen after it in its branch
  assert.deepEqual(q(["x=1", "print(x)", "x=2\nclass C:\n    if True:\n        x=100\n        y=x", "print(C.y,x)"], "x"), { c2: `${S}=2\nclass C:\n    if True:\n        x=100\n        y=x`, c3: `print(C.y,${S})` });
  assert.deepEqual(q(["x=1", "print(x)", "x=2\nclass C:\n    if True:\n        x=100\n    y=x", "print(C.y,x)"], "x"), { c2: `${S}=2\nclass C:\n    if True:\n        x=100\n    y=x`, c3: `print(C.y,${S})` });
  // ... and before it, the module's
  assert.deepEqual(q(["x=1", "print(x)", "x=2\nclass C:\n    for i in range(2):\n        y=1\n    z=x\n    with open('f') as x:\n        pass", "print(C.z,x)"], "x"), { c2: `${S}=2\nclass C:\n    for i in range(2):\n        y=1\n    z=${S}\n    with open('f') as x:\n        pass`, c3: `print(C.z,${S})` });
  // lambdas, comprehensions and functions under a compound statement do not see the class's x
  assert.deepEqual(q(["x=1", "print(x)", "x=2\nclass C:\n    x=100\n    f=lambda self: x", "print(C().f(),x)"], "x"), { c2: `${S}=2\nclass C:\n    x=100\n    f=lambda self: ${S}`, c3: `print(C().f(),${S})` });
  assert.deepEqual(q(["x=1", "print(x)", "x=2\nclass C:\n    x=100\n    ys=[x for _i in range(1)]", "print(C.ys,x)"], "x"), { c2: `${S}=2\nclass C:\n    x=100\n    ys=[${S} for _i in range(1)]`, c3: `print(C.ys,${S})` });
  assert.deepEqual(q(["x=1", "print(x)", "x=2\nclass C:\n    x=100\n    if True:\n        def f(self): return x", "print(C().f(),x)"], "x"), { c2: `${S}=2\nclass C:\n    x=100\n    if True:\n        def f(self): return ${S}`, c3: `print(C().f(),${S})` });
  // the first iterable of a comprehension is evaluated in the class body
  assert.deepEqual(q(["x=1", "print(x)", "x=2\nclass C:\n    x=[100]\n    ys=[i for i in x]", "print(C.ys,x)"], "x"), { c2: `${S}=2\nclass C:\n    x=[100]\n    ys=[i for i in x]`, c3: `print(C.ys,${S})` });
  // a load that reads the class's x or the module's depending on the run cannot be renamed
  assert.equal(q(["x=1", "print(x)", "x=2\nclass C:\n    if c:\n        x=100\n    y=x", "print(C.y,x)"], "x"), null);
  assert.equal(q(["x=1", "print(x)", "x=2\nclass C:\n    for i in range(2):\n        y=x\n        x=i", "print(C.y,x)"], "x"), null);
  assert.equal(q(["x=1", "print(x)", "x=2\nclass C:\n    x+=1", "print(C.x,x)"], "x"), null);
  // `except E as x` deletes x at its end; `global x` in a class body makes it the module's
  assert.deepEqual(q(["x=1", "print(x)", "x=2\nclass C:\n    x=100\n    try:\n        pass\n    except E as x:\n        pass\n    y=x", "print(C.y,x)"], "x"), null);
  assert.deepEqual(q(["x=1", "print(x)", "x=2\nclass C:\n    global x\n    x=3\n    y=x", "print(C.y,x)"], "x"), { c2: `${S}=2\nclass C:\n    global ${S}\n    ${S}=3\n    y=${S}`, c3: `print(C.y,${S})` });
  // var('x') after an escaped triple quote in a string is text
  assert.deepEqual(q(["x=1", "print(x)", 'x=2\nprint("""hello\\"""\nvar(\'x\')\nbye""")', "print(x)"], "x", "sage"), { c2: `${S}=2\nprint("""hello\\"""\nvar('x')\nbye""")`, c3: `print(${S})` });
});

test("fifth review: break, continue, loop else, with, del of a tuple, walrus, bare annotations, except as", () => {
  const q = (codes: string[], name: string) => {
    const cells = codes.map((code, i) => { const a = analyzeCell(code, "c"); return { id: `c${i}`, code, defines: a.defs.has(name), reads: a.refs.has(name) }; });
    const r = renameRedefinitions(cells, name, new Set([name]), "python", "\u02b9");
    return r && Object.fromEntries(r);
  };
  const S = "x\u02b92";
  // a loop that binds or deletes the name leaves its reads after it undetermined: refused
  for (const loop of ["    for _i in range(1):\n        del x\n        break\n        x=200", "    for _i in range(1):\n        del x\n        continue\n        x=200", "    for _i in range(1):\n        break\n    else:\n        del x"]) {
    assert.equal(q(["x=1", "print(x)", `x=2\nclass C:\n    x=100\n${loop}\n    y=x`, "print(C.y,x)"], "x"), null, loop);
  }
  // a with body may stop anywhere (a context manager may suppress the exception)
  assert.equal(q(["x=1", "print(x)", "x=2\nclass C:\n    with Ignore():\n        1/0\n        x=100\n    y=x", "print(C.y,x)"], "x"), null);
  // del (x, z) deletes x
  assert.deepEqual(q(["x=1", "print(x)", "x=2\nclass C:\n    x=100\n    z=200\n    del (x,z)\n    y=x", "print(C.y,x)"], "x"), { c2: `${S}=2\nclass C:\n    x=100\n    z=200\n    del (x,z)\n    y=${S}`, c3: `print(C.y,${S})` });
  // a walrus in a test binds the class's x
  assert.deepEqual(q(["x=1", "print(x)", "x=2\nclass C:\n    if (x:=100):\n        y=x", "print(C.y,x)"], "x"), { c2: `${S}=2\nclass C:\n    if (x:=100):\n        y=x`, c3: `print(C.y,${S})` });
  // `x: int` alone binds nothing
  assert.deepEqual(q(["x=1", "print(x)", "x=2\nclass C:\n    x: int\n    y=x", "print(C.y,x)"], "x"), { c2: `${S}=2\nclass C:\n    x: int\n    y=${S}`, c3: `print(C.y,${S})` });
  // `except E as x` binding the global (a class body's global, or the module's)
  assert.deepEqual(q(["x=1", "print(x)", "x=2\nclass C:\n    global x\n    try:\n        1/0\n    except ZeroDivisionError as x:\n        y=str(x)", "print(C.y)"], "x"), { c2: `${S}=2\nclass C:\n    global ${S}\n    try:\n        1/0\n    except ZeroDivisionError as ${S}:\n        y=str(${S})` });
  assert.deepEqual(q(["x=1", "print(x)", "x=2\ntry:\n    1/0\nexcept ZeroDivisionError as x:\n    y=str(x)", "print(y, x)"], "x"), { c2: `${S}=2\ntry:\n    1/0\nexcept ZeroDivisionError as ${S}:\n    y=str(${S})`, c3: `print(y, ${S})` });
  // deep loops are analyzed in linear time
  const deep = "x=2\nclass C:\n" + Array.from({ length: 40 }, (_, i) => " ".repeat(4 * (i + 1)) + `for _i${i} in range(1):`).join("\n") + "\n" + " ".repeat(164) + "z=x";
  const t = Date.now();
  assert.ok(q(["x=1", "print(x)", deep, "print(C.z,x)"], "x"));
  assert.ok(Date.now() - t < 1000, `${Date.now() - t} ms`);
});

test("sixth review: walrus that may not run, bindings in def and class headers, except as after its type", () => {
  const q = (codes: string[], name: string) => {
    const cells = codes.map((code, i) => { const a = analyzeCell(code, "c"); return { id: `c${i}`, code, defines: a.defs.has(name), reads: a.refs.has(name) }; });
    const r = renameRedefinitions(cells, name, new Set([name]), "python", "\u02b9");
    return r && Object.fromEntries(r);
  };
  const S = "x\u02b92";
  const cls = (body: string) => q(["x=1", "print(x)", `x=2\nclass C:\n${body}`, "print(C.y,x)"], "x");
  // a := that may not run: the read after it is undetermined (refused)
  for (const body of ["    if 0 > 1 > (x:=100):\n        pass\n    y=x", "    assert True,(x:=100)\n    y=x", "    if False and (x:=100):\n        pass\n    y=x", "    if True or (x:=100):\n        y=x", "    (x:=100) if False else None\n    y=x"]) assert.equal(cls(body), null, body);
  // one that surely runs binds the class's x
  assert.deepEqual(cls("    (x:=100) and False\n    y=x"), { c2: `${S}=2\nclass C:\n    (x:=100) and False\n    y=x`, c3: `print(C.y,${S})` });
  // := in a def's defaults or a class's bases binds the class's x
  assert.deepEqual(cls("    def f(a=(x:=100)):\n        pass\n    y=x"), { c2: `${S}=2\nclass C:\n    def f(a=(x:=100)):\n        pass\n    y=x`, c3: `print(C.y,${S})` });
  assert.deepEqual(cls("    class D(object if (x:=100) else object):\n        pass\n    y=x"), { c2: `${S}=2\nclass C:\n    class D(object if (x:=100) else object):\n        pass\n    y=x`, c3: `print(C.y,${S})` });
  // x = x + 1 in a class body reads the module's x (not refused)
  assert.deepEqual(cls("    x = x + 1\n    y=x"), { c2: `${S}=2\nclass C:\n    x = ${S} + 1\n    y=x`, c3: `print(C.y,${S})` });
  // the target of `except E as x` is the one after E, not text in a string
  assert.deepEqual(q(["x=1", "print(x)", "x=2\ntry:\n    1/0\nexcept (ZeroDivisionError if 'as x:' else Exception) as x:\n    result=str(x)", "print(result, x)"], "x"),
    { c2: `${S}=2\ntry:\n    1/0\nexcept (ZeroDivisionError if 'as x:' else Exception) as ${S}:\n    result=str(${S})`, c3: `print(result, ${S})` });
  assert.deepEqual(q(["x=1", "print(x)", "x=2\ntry:\n    1/0\nexcept (ValueError, ZeroDivisionError) as x:\n    result=str(x)", "print(result, x)"], "x"),
    { c2: `${S}=2\ntry:\n    1/0\nexcept (ValueError, ZeroDivisionError) as ${S}:\n    result=str(${S})`, c3: `print(result, ${S})` });
  // a function's := in a comprehension makes x its local
  assert.deepEqual(q(["x=1", "print(x)", "x=2\ndef f():\n    [(x := i) for i in range(3)]\n    return x", "print(f(), x)"], "x"), { c2: `${S}=2\ndef f():\n    [(x := i) for i in range(3)]\n    return x`, c3: `print(f(), ${S})` });
});

test("an initialization after a prologue sharing its line: split there, and taken out as written (REACT-5EE9-1)", () => {
  const src = '"doc"; print(x)\nif False:\n    x = 2';
  const out = renameInCell(src, "x", "xʹ2", { from: "definition" })!;
  const lines = out.split("\n");
  // (in plain Python: the docstring, the initialization, then the rest of the line)
  assert.match(lines[0], /^"doc"; # page-order scoping/);
  assert.match(lines[1], /^if 'x' in \(lambda: 0\)\.__globals__/);
  assert.equal(lines[2], "print(xʹ2)");
  // (taken out: the line as written, the initialization at its column)
  const { code, inits } = takeInitLines(out);
  assert.equal(code, '"doc"; print(xʹ2)\nif False:\n    xʹ2 = 2');
  assert.deepEqual(inits, [["xʹ2", "x", 1, 7]]);
  // (two names: both initializations there, in order)
  const two = renameInCell(out, "y", "yʹ2", { from: "definition" });
  assert.equal(two, out); // (no y)
  const both = renameInCell(renameInCell('"dé"; print(x, y)\nif False:\n    x = y = 2', "x", "xʹ2", { from: "definition" })!, "y", "yʹ2", { from: "definition" })!;
  const t = takeInitLines(both);
  assert.equal(t.code, '"dé"; print(xʹ2, yʹ2)\nif False:\n    xʹ2 = yʹ2 = 2');
  assert.deepEqual(t.inits.map(([n, , l, c]) => [n, l, c]), [["yʹ2", 1, 7], ["xʹ2", 1, 7]]); // (UTF-8 bytes)
});

test("a bare annotation alone keeps the value; a module's global after a use stays an error (REACT-5EE9-2, 3)", () => {
  // (an annotation alone binds nothing, so the cell defines nothing and reads x: REACT-44C5-1)
  assert.equal(renameInCell("x: int\nprint(x)", "x", "xʹ2", { from: "definition" }), "x: int\nprint(x)");
  assert.deepEqual([...analyzeCell("x: int\nprint(x)", "c").defs], []);
  // (valid as written: the global keeps its name)
  assert.match(renameInCell("global x\nif False:\n    x = 2\nprint(x)", "x", "xʹ2", { from: "definition" })!, /\nglobal x\nif False:\n    xʹ2 = 2/);
  // (invalid as written: renamed, so Python still rejects it)
  assert.match(renameInCell("if False:\n    x = 2\nglobal x\nprint(x)", "x", "xʹ2", { from: "definition" })!, /\nglobal xʹ2\n/);
  assert.match(renameInCell("def f(a=x): pass\nif False:\n    x = 2\nglobal x", "x", "xʹ2", { from: "definition" })!, /\nglobal xʹ2$/);
  // (a use in a lambda's or a comprehension's body is not the module's)
  assert.match(renameInCell("f = lambda: x\n[x for _ in ()]\nglobal x\nif False:\n    x = 2", "x", "xʹ2", { from: "definition" })!, /\nglobal x\n/);
});

test("a prologue's logical line goes on after a backslash; imports and later-evaluated annotations are not uses before a global (REACT-D2C5-1, 2)", () => {
  // (split at the statement, on the next physical line)
  const src = '"doc"; \\\nprint(x)\nif False:\n    x = 2';
  const out = renameInCell(src, "x", "xʹ2", { from: "definition" })!;
  const lines = out.split("\n");
  assert.equal(lines[0], '"doc"; \\');
  assert.match(lines[1], /^# page-order scoping/);
  assert.match(lines[2], /^if 'x' in/);
  assert.equal(lines[3], "print(xʹ2)");
  assert.deepEqual(takeInitLines(out), { code: '"doc"; \\\nprint(xʹ2)\nif False:\n    xʹ2 = 2', inits: [["xʹ2", "x", 2, 0]] });
  // (two names: the second goes after the logical line too, never inside it)
  const both = renameInCell(renameInCell('"doc"; \\\nprint(x, y)\nif False:\n    x = y = 2', "x", "xʹ2", { from: "definition" })!, "y", "yʹ2", { from: "definition" })!;
  const t = takeInitLines(both);
  assert.equal(t.code, '"doc"; \\\nprint(xʹ2, yʹ2)\nif False:\n    xʹ2 = yʹ2 = 2');
  assert.deepEqual(t.inits.map(([n, , l, c]) => [n, l, c]), [["yʹ2", 2, 0], ["xʹ2", 2, 0]]);
  // (a backslash, then a blank line: a logical line of its own, so the initialization comes after it)
  assert.match(renameInCell('"doc"; \\\n\nprint(x)\nif False:\n    x = 2', "x", "xʹ2", { from: "definition" })!, /^"doc"; \\\n\nif 'x' in .*\nprint\(xʹ2\)/);
  // (valid as written, so the global keeps its name: an import, an annotation of something else)
  for (const before of ["if False:\n    import math as x", "if False:\n    from math import floor as x", "def f(a: x) -> x: pass", "y: x = 3"]) {
    assert.match(renameInCell(before + "\nglobal x\nif False:\n    x = 2\nprint(x)", "x", "xʹ2", { from: "definition" })!, /\nglobal x\n/, before);
  }
  // (invalid as written: a default, an annotated target, a read after an import)
  for (const before of ["def f(a=x): pass", "x: int", "import math as x\nprint(x)"]) {
    assert.match(renameInCell(before + "\nglobal x\nif False:\n    x = 2\nprint(x)", "x", "xʹ2", { from: "definition" })!, /\nglobal xʹ2\n/, before);
  }
});

test("parenthesized annotations and CRLF lines (REACT-D304-1, 2)", () => {
  // (`(x): int` is no use of x before a module's global: the global keeps its name)
  assert.match(renameInCell("(x): int\nglobal x\nif False:\n    x = 2\nprint(x)", "x", "x\u02b92", { from: "definition" })!, /^if 'x' in .*\n\(x\u02b92\): int\nglobal x\n/);
  // (a cell whose only binding is an annotation, in a function declaring x global: initialized)
  // (an annotation alone, in a function declaring x global: no definition either, 44C5-1)
  assert.deepEqual([...analyzeCell("def f():\n    global x\n    (x): int\n    print(x)\nf()", "c").defs], ["f"]);
  // (a backslash before \r\n continues the line too)
  const out = renameInCell('"doc"; \\\r\nprint(x)\r\nif False:\r\n    x = 2', "x", "x\u02b92", { from: "definition" })!;
  assert.match(out, /^"doc"; \\\r\n# page-order scoping[^\n]*\nif 'x' in [^\n]*\nprint\(x\u02b92\)\r\n/);
});

test("an annotation alone binds nothing: dependencies, and functions' locals (REACT-44C5-1, 2)", () => {
  const refs = (code: string) => [...analyzeCell(code, "c").refs].sort();
  // (`(x): int` in a function: x is still the global)
  assert.deepEqual(refs("def f():\n    (x): int\n    return x"), ["x"]);
  assert.deepEqual(refs("def f():\n    ((x)): int\n    return x"), ["x"]);
  // (`x: int` in a function makes x local; in a class body it binds nothing)
  assert.deepEqual(refs("def f():\n    x: int\n    return x"), []);
  assert.deepEqual(refs("class C:\n    x: int\n    y = x"), ["int", "x"]);
  // (an attribute's or an item's evaluates the object and the index)
  assert.deepEqual(refs("a.b: int\nitems[k]: int"), ["a", "items", "k"]);
  // (renaming: `return x` in such a function reads the new name)
  assert.equal(renameInCell("x = x + 1\ndef f():\n    (x): int\n    return x\nprint(f())", "x", "x\u02b92", { from: "definition" }),
    "x\u02b92 = x + 1\ndef f():\n    (x\u02b92): int\n    return x\u02b92\nprint(f())");
});

test("annotations Python never evaluates are no references; an annotation alone mutates nothing (REACT-3A97-1, 2)", () => {
  const a = (code: string) => analyzeCell(code, "c");
  const refs = (code: string) => [...a(code).refs].sort();
  // (in a function, and for targets that are not simple names: never evaluated)
  assert.deepEqual(refs("def f():\n    y: x\n    return 3"), []);
  assert.deepEqual(refs("def f():\n    (y): x = 1\n    return y"), []);
  assert.deepEqual(refs("(y): x"), []);
  assert.deepEqual(refs("a.b: x"), ["a"]);
  // (a simple name at the top level: evaluated when asked for, a reference)
  assert.deepEqual(refs("y: x"), ["x"]);
  // (`a[i]: int` neither fetches nor stores: a and i are read, a is not changed)
  assert.deepEqual([...a("a[i]: int").mutations ?? []], []);
  assert.deepEqual(refs("a[i]: int"), ["a", "i"]);
});

test("an annotation Python never evaluates is not renamed or counted (REACT-2894-1)", () => {
  // (of a target that is not a simple name: left as written, and no read before the definition)
  assert.equal(renameInCell("(y): x\nx = x + 1\nprint(x)", "x", "xʹ2", { from: "definition" }), "(y): x\nxʹ2 = x + 1\nprint(xʹ2)");
  assert.equal(renameInCell("a[0]: x\nx = x + 1", "x", "xʹ2", { from: "definition" }), "a[0]: x\nxʹ2 = x + 1");
  // (in a function called before the definition: no read through it)
  assert.equal(renameInCell("def f():\n    y: x = 1\n    return y\nf()\nx = x + 1", "x", "xʹ2", { from: "definition" }), "def f():\n    y: x = 1\n    return y\nf()\nxʹ2 = x + 1");
});

test("a class's annotation inside a function is evaluated, unless it is text (REACT-FACA-1)", () => {
  // (asked for after the redefinition: the new name)
  assert.equal(renameInCell("def f():\n    class C:\n        y: x\n    return C\nx = x + 1\nprint(f().__annotations__['y'])", "x", "x\u02b92", { from: "definition" }),
    "def f():\n    class C:\n        y: x\u02b92\n    return C\nx\u02b92 = x + 1\nprint(f().__annotations__['y'])");
  // (a method's local annotation is still never evaluated)
  assert.equal(renameInCell("class C:\n    def m(self):\n        y: x = 1\n        return y\nx = x + 1", "x", "x\u02b92", { from: "definition" }), "class C:\n    def m(self):\n        y: x = 1\n        return y\nx\u02b92 = x + 1");
  // (with `from __future__ import annotations` the annotation is text that
  // type-hint functions resolve: neither renaming it nor keeping it is
  // right, so the cell is refused, REACT-72DC-1)
  assert.equal(renameInCell("from __future__ import annotations\ndef f():\n    class C:\n        y: x\n    return C\nx = x + 1\nprint(f().__annotations__['y'])", "x", "x\u02b92", { from: "definition" }), null);
});

test("a quoted annotation naming a redefined name is refused, in any cell (REACT-9848-1)", () => {
  for (const code of ['class C:\n    y: "x"', 'def f(a: "list[x]") -> "x": pass', 'y: "x | None"']) assert.equal(forwardRefers(code, "x"), true, code);
  for (const code of ['from typing import Literal\nclass C:\n    y: Literal["x"]', 'def f():\n    y: "x" = 1', 's = "x"', 'class C:\n    y: "xx"', 'o.a: "x"']) assert.equal(forwardRefers(code, "x"), false, code);
  // (the cell holding it need not be renamed itself: its text resolves the global)
  const cells = [
    { id: "a", code: 'class C:\n    y: "x"', defines: false, reads: false },
    { id: "b", code: "x = 1", defines: true, reads: false },
    { id: "c", code: "x = 2", defines: true, reads: false },
  ];
  assert.equal(renameRedefinitions(cells, "x", new Set(), "python", "\u02b9"), null);
  assert.notEqual(renameRedefinitions(cells.slice(1), "x", new Set(), "python", "\u02b9"), null);
});

test("IPython's line magics and shell lines are kept as written; the code around them is renamed", () => {
  assert.equal(
    renameInCell("%reload_ext autoreload\n%autoreload 2\ndef helper(x):\n    return x\nhelper(1)", "helper", "helper_2", { from: "definition" }),
    "%reload_ext autoreload\n%autoreload 2\ndef helper_2(x):\n    return x\nhelper_2(1)",
  );
  assert.equal(renameInCell("!pip install q\nx = 1\nprint(x)", "x", "x_2", { from: "definition" }), "!pip install q\nx_2 = 1\nprint(x_2)");
  // (indented, in a block: its own indentation)
  assert.equal(renameInCell("if True:\n    %time y = 2\nx = 1", "x", "x_2", { from: "definition" }), "if True:\n    %time y = 2\nx_2 = 1");
  // a magic naming it would keep the old name there: refused; so is a cell magic, whose cell isn't Python
  assert.equal(renameInCell("%timeit helper(1)\ndef helper(x):\n    return x", "helper", "helper_2", { from: "definition" }), null);
  assert.equal(renameInCell("%%time\nx = 1", "x", "x_2", { from: "definition" }), null);
  // a `!=` starting a continued line is Python, not a shell line
  assert.equal(renameInCell("x = 1\ny = (x\n     != 2)", "x", "x_2", { from: "definition" }), "x_2 = 1\ny = (x_2\n     != 2)");
});

test("page-order scoping follows CPython's bindings, or refuses (audit B1303)", () => {
  // (cells c0 `x = 1`, c1 defining x again, c2 reading it: what each renamed cell becomes, or null where renaming
  // cannot keep the meaning and the notebook says so instead of printing a wrong value)
  const P = "\u02b9";
  const r = (c1: string, c2: string, mode: "python" | "sage" = "python", name = "x") => {
    const cells = [{ id: "c0", code: `${name}=1`, defines: true, reads: false }, { id: "c1", code: c1, defines: true, reads: true }, { id: "c2", code: c2, defines: false, reads: true }];
    const m = renameRedefinitions(cells, name, new Set([name]), mode, P);
    return m === null ? null : Object.fromEntries(m);
  };
  // 1: a pattern's capture binds the name: renamed with the others
  assert.deepEqual(r("x=2\nmatch 3:\n    case x: pass", "print(x)"), { c1: `x${P}2=2\nmatch 3:\n    case x${P}2: pass`, c2: `print(x${P}2)` });
  assert.deepEqual(r("x=2\nmatch [3]:\n    case [*x]: pass", "print(x)")?.c1, `x${P}2=2\nmatch [3]:\n    case [*x${P}2]: pass`);
  assert.deepEqual(r("x=2\nmatch {}:\n    case {**x}: pass", "print(x)")?.c1, `x${P}2=2\nmatch {}:\n    case {**x${P}2}: pass`);
  // (#5496: `**x` on a line before the `}`, after comments and commas, the name on a later line than `**`;
  // not a `**x` in a key's string or in a comment after the capture)
  assert.ok(r('match {"a":3}:\n    case {\n        **x,\n    }: pass', "print(x)")?.c1.endsWith(`\nmatch {"a":3}:\n    case {\n        **x${P}2,\n    }: pass`));
  assert.deepEqual(r('x=2\nmatch {"a":3}:\n    case {\n        **x,\n    }: pass', "print(x)"), { c1: `x${P}2=2\nmatch {"a":3}:\n    case {\n        **x${P}2,\n    }: pass`, c2: `print(x${P}2)` });
  assert.deepEqual(r('x=2\nmatch {"a":3}:\n    case {"b": 1,\n          **x  # rest\n          ,  # done\n    }: pass', "print(x)")?.c1, `x${P}2=2\nmatch {"a":3}:\n    case {"b": 1,\n          **x${P}2  # rest\n          ,  # done\n    }: pass`);
  assert.deepEqual(r('x=2\nmatch {"a":3}:\n    case {"**x#": 1, ** \\\n x}: pass', "print(x)")?.c1, `x${P}2=2\nmatch {"a":3}:\n    case {"**x#": 1, ** \\\n x${P}2}: pass`);
  assert.deepEqual(r('x=2\nmatch {"a":3}:\n    case {\n        # **x\n        **x, # **x\n    }: pass', "print(x)")?.c1, `x${P}2=2\nmatch {"a":3}:\n    case {\n        # **x\n        **x${P}2, # **x\n    }: pass`);
  assert.deepEqual(r('x=2\nmatch {"a":3}:\n    case {"k": [x2, *_],\n        **x}: pass', "print(x)")?.c1, `x${P}2=2\nmatch {"a":3}:\n    case {"k": [x2, *_],\n        **x${P}2}: pass`);
  assert.deepEqual(r('x=2\nmatch {"a":3}:\n    case {\n        **\n        x\n    }: pass', "print(x)")?.c1, `x${P}2=2\nmatch {"a":3}:\n    case {\n        **\n        x${P}2\n    }: pass`);
  assert.deepEqual(r('é=2\nmatch {"a":3}:\n    case {"é": 1,\n      **é}: pass', "print(é)", "python", "é")?.c1, `é${P}2=2\nmatch {"a":3}:\n    case {"é": 1,\n      **é${P}2}: pass`);
  // (a `)` closing a parenthesized value before the capture; CRLF line ends, with a comment or a `\` before or
  // after `**`; U+2028/9 inside a comment: still renamed, as on one line before)
  assert.deepEqual(r('x=2\nmatch {"a": 1, "b": 3}:\n    case {"a": (1), **x}: pass', "print(x)")?.c1, `x${P}2=2\nmatch {"a": 1, "b": 3}:\n    case {"a": (1), **x${P}2}: pass`);
  assert.deepEqual(r('x=2\nmatch {"a": 1, "b": 3}:\n    case {"a": ((1 | 2)),\n        **x}: pass', "print(x)")?.c1, `x${P}2=2\nmatch {"a": 1, "b": 3}:\n    case {"a": ((1 | 2)),\n        **x${P}2}: pass`);
  assert.deepEqual(r('x=2\r\nmatch {"a": 1, "b": 3}:\r\n    case {\r\n        # capture\r\n        **x}: pass', "print(x)")?.c1, `x${P}2=2\r\nmatch {"a": 1, "b": 3}:\r\n    case {\r\n        # capture\r\n        **x${P}2}: pass`);
  assert.deepEqual(r('x=2\r\nmatch {"a": 1, "b": 3}:\r\n    case {"a": 1, \\\r\n        ** \\\r\n x}: pass', "print(x)")?.c1, `x${P}2=2\r\nmatch {"a": 1, "b": 3}:\r\n    case {"a": 1, \\\r\n        ** \\\r\n x${P}2}: pass`);
  // (a lone \r ends a line for Python only: the capture's line is not the one the scan would read, where a
  // `**x` in a comment is not the capture; refused, as on master, not renamed in the comment)
  assert.equal(r('x=2\nmatch {"a": 1, "b": 3}:\r    case {"a": (1),\n        # (extras) **x\n        **x}: pass', "print(x)"), null);
  assert.deepEqual(r('x=2\nmatch {"a": 1, "b": 3}:\n    case {\n        # before\u2028after\u2029\n        **x}: pass', "print(x)")?.c1, `x${P}2=2\nmatch {"a": 1, "b": 3}:\n    case {\n        # before\u2028after\u2029\n        **x${P}2}: pass`);
  // 2: `global x` in a function inside one with its own x: the module's x
  assert.deepEqual(r("x=2", "def f(x):\n    def g():\n        global x\n        return x\n    return g()\nprint(f(x))")?.c2, `def f(x):\n    def g():\n        global x${P}2\n        return x${P}2\n    return g()\nprint(f(x${P}2))`);
  // 3: a class body's own name read before it binds it is the module's, not the enclosing function's
  assert.deepEqual(r("x=2", "def f(x):\n    class C:\n        print(x)\n        x=3\nf(x)")?.c2, `def f(x):\n    class C:\n        print(x${P}2)\n        x=3\nf(x${P}2)`);
  // (a name it does not bind is the function's, as before)
  assert.deepEqual(r("x=2", "def f(x):\n    class C:\n        y = x\n    return C.y")?.c2, "def f(x):\n    class C:\n        y = x\n    return C.y");
  // 4: a metaclass's namespace may hold the name: refused
  assert.equal(r("x=2", "class M(type):\n    __prepare__ = lambda *a: {'x': 9}\nclass C(metaclass=M): print(x)"), null);
  // (#5497: so may an inherited one, from a base or a base's base (CPython prints 9): refused, as is a base not surely
  // made by `type` (another cell's, an import's, an attribute, `*bases`, a function's parameter, or with a magic cell))
  const pm = "class M(type):\n    __prepare__ = lambda *a: {'x': 9}\nclass B(metaclass=M): pass\n";
  assert.equal(r("x=2", pm + "class C(B): print(x)"), null);
  assert.equal(r("x=2", pm + "class D(B): pass\nclass C(D): print(x)"), null);
  for (const c2 of ["class C(Base): print(x)", "import enum\nclass C(enum.Enum): A = x", "class C(*[object]): print(x)", "def f(B):\n    class C(B): print(x)\nf(object)", "%matplotlib inline\nclass C(object): print(x)"]) assert.equal(r("x=2", c2), null, c2);
  // (a base made by `type`, a builtin or a notebook class without keywords, renames; and a method body, which does
  // not see the class namespace, renames under any base)
  assert.deepEqual(r("x=2", "class B: pass\nclass C(B, Exception): y = x")?.c2, `class B: pass\nclass C(B, Exception): y = x${P}2`);
  assert.deepEqual(r("x=2", "class C(object): print(x)")?.c2, `class C(object): print(x${P}2)`);
  assert.deepEqual(r("x=2", pm + "class C(B):\n    def g(self): return x")?.c2, pm + `class C(B):\n    def g(self): return x${P}2`);
  // (a builtin name the notebook binds is not the builtin)
  assert.equal(r("x=2\nobject=B", "class C(object): print(x)"), null);
  // 5, 7, 18: text spelling a new name (after NFKC, or by an escape) is refused
  assert.equal(r("x=2", "def f(\uff58\u02b92): return x\nprint(f(9), x)"), null);
  assert.equal(r("x=2", 'print(f"x\\u02b92 {x}")'), null);
  assert.equal(r("x=2", 'print(x); raise ValueError("x\\N{MODIFIER LETTER PRIME}2")'), null);
  // 6: the `global` statement, not the same words in a string before it
  assert.deepEqual(r("x=2\ndef f(): print('global x'); global x; x=3\nf()", "print(x)")?.c1, `x${P}2=2\ndef f(): print('global x'); global x${P}2; x${P}2=3\nf()`);
  // 8: the name reached by a string: refused
  assert.equal(r("x=2", "print(globals()['x'], x)"), null);
  assert.equal(r("x=2", "print(eval('x + 1'))"), null);
  // (a string naming it, without reaching globals, is text: renamed around it)
  assert.deepEqual(r("x=2", "print('x is', x)")?.c2, `print('x is', x${P}2)`);
  // 9, 10, 11 (Sage): var('x') under an if, a shadowed var, a symbolic function's argument: refused
  assert.equal(r("x=2\nif True: var('x')", "print(x)", "sage"), null);
  assert.equal(r("x=2\nprint((lambda var: var('x'))(len), x)", "print(x)", "sage"), null);
  assert.equal(r("t=2\nf(t)=t+1", "print(t)", "sage", "t"), null);
  // (var('x') as a whole assignment's value, or on its own line, is renamed as before)
  assert.deepEqual(r("x = var('x')", "print(x)", "sage")?.c1, `x${P}2 = SR.var('x')`);
  // 13: an `as` alias continued on the next line
  assert.deepEqual(r("from math import sqrt as \\\n x", "print(x(9))")?.c1, `from math import sqrt as \\\n x${P}2`);
  // (review of 0695ea68) what renames as before: a metaclass class that only stores; a maybe-bound class name in a
  // function; comments, raw strings and an eval of a local; Sage var() in parentheses or with keywords; a comment
  // spelling Sage's preparse
  const meta = "class M(type):\n    __prepare__ = lambda *a: {'x': 9}\n";
  // (a class with keywords in a function reading a name it binds later: the prepared namespace's or the module's, never
  // the function's: refused, #5580)
  assert.equal(r("x=2", meta + "def f(x):\n    class C(metaclass=M):\n        print(x)\n        x=3\nf(x)"), null);
  assert.deepEqual(r("x=2", "class C(metaclass=type): x=3\nprint(C.x, x)")?.c2, `class C(metaclass=type): x=3\nprint(C.x, x${P}2)`);
  // (a maybe-bound class name in a function: the module's or the class's depending on the run (choose=True gives 3,
  // choose=False the module's 2, with the same text): refused, final review 5)
  assert.equal(r("x=2\nchoose=True", "def f(x):\n    class C:\n        if choose: x=3\n        print(x)\nf(x)"), null);
  assert.deepEqual(r("x=2", "print(x)  # globals()['x'] and x" + P + "2")?.c2, "print(x" + P + "2)  # globals()['x'] and x" + P + "2");
  assert.deepEqual(r("x=2", 'print(r"x\\u02b92", x)')?.c2, `print(r"x\\u02b92", x${P}2)`);
  assert.deepEqual(r("x=2", "def f(x): return eval('x')\nprint(f(5), x)")?.c2, `def f(x): return eval('x')\nprint(f(5), x${P}2)`);
  assert.deepEqual(r("x = (var('x'))", "print(x)", "sage")?.c1, `x${P}2 = (SR.var('x'))`);
  assert.deepEqual(r("x = var('x', domain='real')", "print(x)", "sage")?.c1, `x${P}2 = SR.var('x', domain='real')`);
  assert.deepEqual(r("x=2", 'print(x)  # __tmp__=var("x")', "sage")?.c2, `print(x${P}2)  # __tmp__=var("x")`);
  // (MATLAB: its own renamer; the Python checks do not apply)
  const m = renameRedefinitions([{ id: "c0", code: "x=1;", defines: true, reads: false }, { id: "c1", code: "x=2;", defines: true, reads: false }, { id: "c2", code: "fprintf('%d\\n', x); % eval('x') example", defines: false, reads: true }], "x", new Set(["x"]), "matlab", P);
  assert.notEqual(m, null);
  // (and what is now renamed or refused: a `global` list with a combining mark; a metaclass class's default; a class
  // with keywords inside a plain class; a fully escaped new name; globals() by an escaped or a multiline string; Sage
  // var() binding x from another statement, or by an escape; a notebook's own var)
  assert.deepEqual(r("x=2\ndef f():\n    global a\u0304x, x\n    x=3\nf()", "print(x)")?.c1, `x${P}2=2\ndef f():\n    global a\u0304x, x${P}2\n    x${P}2=3\nf()`);
  assert.equal(r("x=2", meta + "class C(metaclass=M):\n    def f(self, value=x): return value\nprint(C().f(), x)"), null);
  assert.equal(r("x=2", meta + "class O:\n    class C(metaclass=M):\n        print(x)"), null);
  assert.equal(r("x=2", 'print(f"\\x78\\u02b92 {x}")'), null);
  assert.equal(r("x=2", "print(globals()['\\x78'], x)"), null);
  assert.equal(r("x=2", "print(eval('''(\nx + 1\n)'''), x)"), null);
  assert.equal(r("x=2\ny=var('x')", "print(x)", "sage"), null);
  assert.equal(r("x=2\nif True: var('\\x78')", "print(x)", "sage"), null);
  assert.equal(r("def var(s): return 42\nx=var('x')", "print(x)", "sage"), null);
  // (final review of dc531b31) renamed as before: a builtin inspected, not called; a keyword class's default reading a
  // name the class already bound; a comment mentioning var; var() of another name by an escape; and refused: globals()
  // in a function with its own x, or kept in a variable; Sage var('x') in a reading cell; an annotated var
  assert.deepEqual(r("x=2", "print(globals.__name__, 'x', x)")?.c2, `print(globals.__name__, 'x', x${P}2)`);
  assert.deepEqual(r("x=2", "class C(metaclass=type):\n    def x(): return 3\n    def f(self, default=x): return default()\nprint(C().f(), x)")?.c2, `class C(metaclass=type):\n    def x(): return 3\n    def f(self, default=x): return default()\nprint(C().f(), x${P}2)`);
  assert.deepEqual(r("x=2", "print(x) # var = example", "sage")?.c2, `print(x${P}2) # var = example`);
  assert.notEqual(r("x=2\ny=var('\\x79')", "print(x)", "sage"), null);
  assert.equal(r("x=2", "def f(x): return x, globals()['x']\nprint(f(9), x)"), null);
  assert.equal(r("x=2", "ns=globals()\nprint(ns['x'], x)"), null);
  assert.equal(r("x=2", "if True: var('x')\nprint(x)", "sage"), null);
  assert.equal(r("var: object = len\nx=var('x')", "print(x)", "sage"), null);
  assert.deepEqual(r("x=2\ndef f():\n    global a\u203fx, x\n    x=3\nf()", "print(x)")?.c1, `x${P}2=2\ndef f():\n    global a\u203fx, x${P}2\n    x${P}2=3\nf()`);
  // (TESTS review: a string spelling a new name only after NFKC, in eval; globals reached through a module's __dict__)
  assert.equal(r("x=2", "try: print(eval('ｘʹ2'))\nexcept NameError: print('none')"), null);
  assert.equal(r("x=2", "print(__import__('__main__').__dict__['x'], x)"), null);
});

test("B1303 re-land: a var() call refuses renaming only where renaming reaches (the museum-tour board)", () => {
  const cellsOf = (codes: string[], name: string) => codes.map((code, i) => { const a = analyzeCell(code, "c" + i, { mode: "sage" }); return { id: "c" + i, code, defines: a.defs.has(name), soft: !!a.injects?.has(name), reads: a.refs.has(name) }; });
  // (as the scheduler and the page give it: `f(x) = ...` only injects x, a soft definition, #5436)
  // (f(x) = ... above both definitions of x, or between them as on the museum-tour board: it keeps x, and the later
  // R.<x> is renamed)
  for (const codes of [["f(x) = x^5 - x - 1\nprint(f(2))", "R.<x> = QQ[]\nprint(x^2)", "R.<x> = QQ[]\nprint(x^3)"], ["R.<x> = QQ[]\nprint(x^2)", "f(x) = x^5 - x - 1\nprint(f(2))", "R.<x> = QQ[]\nprint(x^3)"]]) {
    const r = renameRedefinitions(cellsOf(codes, "x"), "x", new Set(["x", "f", "R"]), "sage", "\u02b9");
    assert.ok(r, JSON.stringify(codes));
    assert.deepEqual([...r!.keys()], ["c2"]);
  }
  // (after the second definition, where renaming reaches, a cell that calls var('x') without defining it still refuses:
  // B1303 review 6)
  assert.equal(renameRedefinitions(cellsOf(["R.<x> = QQ[]", "R.<x> = QQ[]", "f(x) = x^2"], "x"), "x", new Set(["x", "f", "R"]), "sage", "\u02b9"), null);
});

test("B1303 re-land: a name already written as the renamer would write a new one is in `taken`, not a refusal; one that only NFKC makes so refuses", () => {
  const cellsOf = (codes: string[]) => codes.map((code, i) => { const a = analyzeCell(code, "c" + i); return { id: "c" + i, code, defines: a.defs.has("x"), reads: a.refs.has("x") }; });
  // (the notebook's own names, as the scheduler gives them: every identifier written)
  const taken = (codes: string[]) => new Set(codes.flatMap((c) => [...c.matchAll(/[\p{L}_][\p{L}\p{N}\p{Mn}\p{Mc}_ʹ]*/gu)].map((m) => m[0])));
  const a = ["x = 1", "x = 2", "print(x + xʹ20)"];
  const r = renameRedefinitions(cellsOf(a), "x", taken(a), "python", "ʹ");
  assert.ok(r, "renamed");
  assert.equal(r!.get("c2"), "print(xʹ2 + xʹ20)");
  const b = ["x = 1", "x = 2", "print(ｘʹ2)"];
  assert.equal(renameRedefinitions(cellsOf(b), "x", taken(b), "python", "ʹ"), null);
});

test("B1303 re-land: a fullwidth spelling of a new name refuses even when the code has a longer token containing it (no silent alias)", () => {
  const cellsOf = (codes: string[]) => codes.map((code, i) => { const a = analyzeCell(code, "c" + i); return { id: "c" + i, code, defines: a.defs.has("x"), reads: a.refs.has("x") }; });
  const taken = (codes: string[]) => new Set(codes.flatMap((c) => [...c.matchAll(/[\p{L}_][\p{L}\p{N}\p{Mn}\p{Mc}_ʹ]*/gu)].map((m) => m[0])));
  // (one cell: the fullwidth spelling, and a longer plain token holding "x\u02b92" as a substring)
  const c = ["x = 1", "x = 2", "a" + "x\u02b92 = 3\nprint(\uff58\u02b92)"];
  assert.equal(renameRedefinitions(cellsOf(c), "x", taken(c), "python", "ʹ"), null);
});

test("B1303 re-land, Codex round 1: what renamed before #5449 renames again; the claims that were cheap to close refuse", () => {
  const P = "\u02b9";
  const run = (codes: string[], mode: "python" | "sage" = "python") => {
    const cells = codes.map((code, i) => { let a; try { a = analyzeCell(code, "c" + i, { mode }); } catch { a = { defs: new Set<string>(), refs: new Set<string>(), injects: undefined as Set<string> | undefined }; } return { id: "c" + i, code, defines: a.defs.has("x"), soft: !!a.injects?.has("x"), reads: a.refs.has("x") }; });
    const taken = new Set(codes.flatMap((c) => [...c.matchAll(/[\p{L}_][\p{L}\p{N}\p{Mn}\p{Mc}_\u02b9]*/gu)].map((m) => m[0])));
    const m = renameRedefinitions(cells, "x", taken, mode, P);
    return m === null ? null : Object.fromEntries(m);
  };
  const meta = "class M(type):\n    @classmethod\n    def __prepare__(m, name, bases): return {'x': 9}\n";
  // 1: a class with bases may inherit a metaclass whose namespace may or may not hold the name: in a function, a read of
  // a name the body binds later is refused (keeping the name reads the function's, #5580)
  assert.equal(run(["x=1", "x=2", meta + "class Base(metaclass=M): pass", "def f(x):\n    class C(Base):\n        print(x)\n        x=3\nf(8)\nprint(x)"]), null);
  // 2: an escape no code point has (a syntax error in that cell) does not stop the others
  assert.equal(run(["x=1", "x=2", "print(x)", "var('\\UFFFFFFFF')"], "sage")?.c2, `print(x${P}2)`);
  // 3: var() over lines, with a keyword holding parentheses, and as a whole statement
  assert.equal(run(["x=1", "x=var(\n 'x'\n)", "print(x)"], "sage")?.c1, `x${P}2=SR.var(\n 'x'\n)`);
  assert.equal(run(["x=1", "x=var('x', latex_name='x(t)')", "print(x)"], "sage")?.c1, `x${P}2=SR.var('x', latex_name='x(t)')`);
  assert.equal(run(["x=1", "var('x')\nx=2", "print(x)"], "sage")?.c1, `x${P}2 = SR.var('x')\nx${P}2=2`);
  assert.equal(run(["x=1", "x=2\nvar('x')  # a symbol", "print(x)"], "sage")?.c1, `x${P}2=2\nx${P}2 = SR.var('x')  # a symbol`);
  // (inside brackets a line-start var() is an argument or an item, not a statement: refused)
  assert.equal(run(["x=1", "x=2\nprint(\nvar('x'))", "print(x)"], "sage"), null);
  // 4: a function's own var is not the notebook's; a function's `global var` is
  assert.equal(run(["def helper():\n    var=1\n    return var\nx=1", "x=2", "print(x)"], "sage")?.c2, `print(x${P}2)`);
  assert.equal(run(["def helper():\n    global var\n    var=len\nx=1", "x=2", "print(x)"], "sage"), null);
  // 5: a cell above the second definition is not renamed: its globals() read is the first definition's
  assert.deepEqual(run(["x=1", "print(globals()['x'])", "x=2", "print(x)"]), { c2: `x${P}2=2`, c3: `print(x${P}2)` });
  // 6: an inner class's body is not evaluated in its outer class's metaclass namespace
  assert.equal(run(["x=1", "x=2", "class Outer(metaclass=type):\n    class Inner:\n        y=x\nprint(Outer.Inner.y)"])?.c2, `class Outer(metaclass=type):\n    class Inner:\n        y=x${P}2\nprint(Outer.Inner.y)`);
  // 7: a capture spelled as a new name after NFKC
  assert.equal(run(["x=1", "x=2", "def f(n):\n    match n:\n        case \uff58\u02b92: return x\nprint(f(9), x)"]), null);
  assert.equal(run(["x=1", "x=2", "def f(\uff58\u02b92): return x\nprint(f(9), x)  # x\u02b920"]), null);
  // (round 2, 12: a name another cell already wrote is the notebook's, never one the renamer makes: its fullwidth
  // spelling in this cell is that name, not a refusal)
  assert.equal(run(["x=1", "x=2", "x\u02b92=3", "ax\u02b92=4\ndef f(\uff58\u02b92): return x\nprint(f(9), x, ax\u02b92)"])?.c3, "ax\u02b92=4\ndef f(\uff58\u02b92): return x\u02b93\nprint(f(9), x\u02b93, ax\u02b92)");
  // 9: eval of bytes; a comprehension's variable is not the function's
  assert.equal(run(["x=1", "x=2", "print(eval(b'x'), x)"]), null);
  assert.equal(run(["x=1", "x=2", "def f():\n    [x for x in [0]]\n    return eval('x')\nprint(f(), x)"]), null);
  // 11: a `global` list: the whole name, not the start of x\u203fz
  assert.equal(run(["x=1", "x=2\ndef f():\n    global x\u203fz, x\n    x=3\nf()", "print(x)"])?.c1, `x${P}2=2\ndef f():\n    global x\u203fz, x${P}2\n    x${P}2=3\nf()`);
});

test("#5497 review: a class's base is looked up as CPython does (decorators, enclosing namespaces, local classes) before a class body's read is renamed", () => {
  const P = "\u02b9";
  const run = (codes: string[], mode: "python" | "sage" = "python") => {
    const cells = codes.map((code, i) => { let a; try { a = analyzeCell(code, "c" + i, { mode }); } catch { a = { defs: new Set<string>(), refs: new Set<string>(), injects: undefined as Set<string> | undefined }; } return { id: "c" + i, code, defines: a.defs.has("x"), soft: !!a.injects?.has("x"), reads: a.refs.has("x") }; });
    const taken = new Set(codes.flatMap((c) => [...c.matchAll(/[\p{L}_][\p{L}\p{N}\p{Mn}\p{Mc}_\u02b9]*/gu)].map((m) => m[0])));
    const m = renameRedefinitions(cells, "x", taken, mode, P);
    return m === null ? null : Object.fromEntries(m);
  };
  const S = "class M(type):\n    __prepare__ = lambda *a: {'x': 9}\nclass Special(metaclass=M): pass\n";
  // 1: a decorated base may be anything (here Special: CPython prints 9), directly or through a subclass: refused
  const deco = S + "def decorate(cls): return Special\n@decorate\nclass B: pass\nclass D(B): pass";
  assert.equal(run([deco, "x=1", "x=2", "class C(B): print(x)"]), null);
  assert.equal(run([deco, "x=1", "x=2", "class C(D): print(x)"]), null);
  // 2: a base read in a class body whose metaclass prepared it (CPython 9): refused
  assert.equal(run([S + "class B: pass\nclass OuterMeta(type): __prepare__ = lambda *a: {'B': Special}", "x=1", "x=2", "class Outer(metaclass=OuterMeta):\n    class C(B): print(x)"]), null);
  // (a class body's own plain class before it is that class; one after it may be the global one read before: refused)
  assert.equal(run(["x=1", "x=2", "class Outer:\n    class B: pass\n    class C(B): print(x)"])?.c2, `class Outer:\n    class B: pass\n    class C(B): print(x${P}2)`);
  assert.equal(run([S + "B = Special", "x=1", "x=2", "class Outer:\n    class C(B): print(x)\n    class B: pass"]), null);
  // 3: a `%` line continuing an expression, or in a string, is Python, not a magic (CPython 2); a real magic still refuses
  for (const other of ["y = (5\n     % 2)", 's = """\n%d\n"""']) assert.equal(run([other, "x=1", "x=2", "class C(object): print(x)"])?.c3, `class C(object): print(x${P}2)`, other);
  assert.equal(run(["%matplotlib inline", "x=1", "x=2", "class C(object): print(x)"]), null);
  // 4: a function's parameter is not the global builtin; 5: every builtin exception is made by `type` (CPython 2)
  assert.equal(run(["def identity(object): return object", "x=1", "x=2", "class C(object): print(x)"])?.c3, `class C(object): print(x${P}2)`);
  assert.equal(run(["x=1", "x=2", "class C(NameError): print(x)"])?.c2, `class C(NameError): print(x${P}2)`);
  // 6: a plain class local to a function, or under a module-level if (CPython 2); a function's parameter base: refused
  assert.equal(run(["x=1", "x=2", "def f():\n    class B: pass\n    class C(B): print(x)\nf()"])?.c2, `def f():\n    class B: pass\n    class C(B): print(x${P}2)\nf()`);
  assert.equal(run(["x=1", "x=2", "if True:\n    class B: pass\nclass C(B): print(x)"])?.c2, `if True:\n    class B: pass\nclass C(B): print(x${P}2)`);
  assert.equal(run([S, "x=1", "x=2", "def f(B):\n    class C(B): print(x)\nf(Special)"]), null);
  // 7, 8 (Sage): the var() fallback sees the notebook's classes: another cell's plain class renames (2, x, x), a rebound
  // builtin refuses (Sage prints 2, 9, x)
  assert.deepEqual(run(["class B: pass", "x=1", "x=2", "print(x)", "var('x')\nclass C(B): print(x)", "print(x)"], "sage"), { c2: `x${P}2=2`, c3: `print(x${P}2)`, c4: `x${P}3 = SR.var("x")\nclass C(B): print(x${P}3)`, c5: `print(x${P}3)` });
  assert.equal(run([S + "object = Special", "x=1", "x=2", "print(x)", "var('x')\nclass C(object): print(x)", "print(x)"], "sage"), null);
  // (round 2) 1: a class body binding the base later reads the module's before, never the function's (CPython 9):
  // refused; bound before, it is the class body's own (CPython 2)
  const MB = "class M(type):\n    __prepare__ = lambda *a: {'x': 9}\nclass B(metaclass=M): pass";
  assert.equal(run([MB, "x=1", "x=2", "def f():\n    class B: pass\n    class Outer:\n        class C(B): print(x)\n        class B: pass\nf()"]), null);
  assert.equal(run([MB, "x=1", "x=2", "def f():\n    class Outer:\n        class B: pass\n        class C(B): print(x)\nf()"])?.c3, `def f():\n    class Outer:\n        class B: pass\n        class C(B): print(x${P}2)\nf()`);
  // 2: a long chain of local classes, each with two bases, is looked up once per class, not once per path
  const chain = ["def f():", "    class B0: pass", "    class B1(B0): pass", ...Array.from({ length: 38 }, (_, i) => `    class B${i + 2}(B${i + 1}, B${i}): pass`), "    class C(B39): print(x)", "f()"].join("\n");
  const t0 = Date.now();
  assert.equal(run(["x=1", "x=2", chain])?.c2, chain.replace("print(x)", `print(x${P}2)`));
  assert.ok(Date.now() - t0 < 5000, `${Date.now() - t0} ms`);
  // 3: a function's `global object` that only reads it does not rebind the builtin (CPython 2); one that binds it does
  assert.equal(run(["def identity():\n    global object\n    return object", "x=1", "x=2", "class C(object): print(x)"])?.c3, `class C(object): print(x${P}2)`);
  assert.equal(run(["def rebind():\n    global object\n    object = 1", "x=1", "x=2", "class C(object): print(x)"]), null);
  // 4: dataclasses' dataclass returns a class made by `type` (CPython 2); a `dataclass` the notebook defines may not
  const dc = "from dataclasses import dataclass\n@dataclass\nclass B:\n    n: int = 5";
  assert.equal(run([dc, "x=1", "x=2", "class C(B): print(x)"])?.c3, `class C(B): print(x${P}2)`);
  assert.equal(run(["import dataclasses\n@dataclasses.dataclass(slots=True)\nclass B:\n    n: int = 5", "x=1", "x=2", "class C(B): print(x)"])?.c3, `class C(B): print(x${P}2)`);
  assert.equal(run([S + "def dataclass(cls): return Special\n@dataclass\nclass B: pass", "x=1", "x=2", "class C(B): print(x)"]), null);
});

test("B1303 re-land with #5436: Sage boards through the scheduler (a soft var() cell before the second definition reads, one after it defines)", () => {
  const run = (cells: string[]) => {
    const doc = { format: "sagebrush-board", version: 1, title: "T", mode: "sage", nodes: cells.map((code, i) => ({ id: "c" + i, x: 0, y: i * 300, w: 300, text: "", code })) };
    const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", "board", "run", "-", "--json", "--timeout", "30"], { encoding: "utf8", input: JSON.stringify(doc), timeout: 300_000 });
    const rep = JSON.parse(r.stdout);
    return cells.map((_, i) => { const it = rep.items.find((x: any) => x.id === "c" + i); return it?.error ? "ERROR " + it.error : (it?.stdout ?? "").trim(); });
  };
  // (the page's Sage test: R.<x>, x = var('x'), then var('x') alone after both)
  assert.deepEqual(run(["R.<x> = QQ[]", "print((x^2 - 1).factor())", "x = var('x')\nprint(solve(x^2 == 4, x))", "print(diff(sin(x), x))", "var('x')\nprint(integrate(x, x))", "print((x^3).diff(x))"]),
    ["", "(x - 1) * (x + 1)", "[x == -2, x == 2]", "cos(x)", "1/2*x^2", "3*x^2"]);
  // (the museum-tour orders: f(x) = ... above or between the two R.<x>)
  assert.deepEqual(run(["R.<x> = QQ[]\nprint(x^2)", "f(x) = x^5 - x - 1\nprint(f(2))", "R.<x> = QQ[]\nprint(x^3)"]), ["x^2", "29", "x^3"]);
  assert.deepEqual(run(["f(x) = x^5 - x - 1\nprint(f(2))", "R.<x> = QQ[]\nprint(x^2)", "R.<x> = QQ[]\nprint(x^3)"]), ["29", "x^2", "x^3"]);
  // (a ring keeps the name as written: its elements print it, and it equals the ring of that name)
  assert.deepEqual(run(["R.<x> = QQ[]", "S.<x> = ZZ[]", "print(S == ZZ['x'], x^3)", "P.<x,y> = GF(7)[]", "print(P, x*y)", "K.<x> = NumberField(polygen(QQ)^2 - 2)", "print(K.gen(), x^3)"]),
    ["", "", "True x^3", "", "Multivariate Polynomial Ring in x, y over Finite Field of size 7 x*y", "", "x 2*x"]);
  // (Codex on #5599: an ordinary u, a var('u') cell, an `except ... as u` that does not run, then u: Sage prints u)
  assert.deepEqual(run(["u = 7", "a = var('u')", "try:\n    int('1')\nexcept ValueError as u:\n    pass", "print(u)"]), ["", "", "", "u"]);
});

// Whether renaming a cell built of k statements scales about linearly: the best time at 4k against the best at k, under 8
// times (quadratic is 16), with a floor for timer noise. The two sizes take turns, and up to five times: a busy machine
// makes some runs slow, a quadratic scan all of them. Two turns at least: one slow small run would hide such a scan.
function scales(cell: (k: number) => string): boolean {
  const time = (k: number) => {
    const cells = [{ id: "c0", code: "x=1", defines: true, reads: false }, { id: "c1", code: cell(k), defines: true, reads: false }, { id: "c2", code: "print(x)", defines: false, reads: true }];
    const t = performance.now();
    renameRedefinitions(cells, "x", new Set(["x", "var", "print", "latex_name"]), "sage", "ʹ");
    return performance.now() - t;
  };
  let small = Infinity, large = Infinity;
  for (let r = 0; r < 5; r++) {
    small = Math.min(small, time(2000));
    large = Math.min(large, time(8000));
    if (r > 0 && large < 8 * Math.max(small, 25)) return true;
  }
  return false;
}

test("Sage var() statements in one cell are bound in linear time (#5629 4)", () => {
  const n = 8000;
  const code = Array.from({ length: n }, () => 'var("x")').join("\n");
  const cells = [{ id: "c0", code: "x=1", defines: true, reads: false }, { id: "c1", code, defines: true, reads: false }, { id: "c2", code: "print(x)", defines: false, reads: true }];
  const m = renameRedefinitions(cells, "x", new Set(["x", "var", "print"]), "sage", "ʹ");
  assert.equal(m?.get("c1"), Array.from({ length: n }, () => 'xʹ2 = SR.var("x")').join("\n"));
  // (linear: four times the statements take about four times as long, not sixteen as when quadratic; a ratio, as CI's
  // runners are slower than any fixed bound)
  assert.ok(scales((k) => Array.from({ length: k }, () => 'var("x")').join("\n")), "superlinear");
});

test("Sage var() statements with more string arguments are bound in linear time too: the preparser's string prefixes (Codex review of #6405)", () => {
  const n = 8000;
  const code = 'x = var("x")\n' + Array.from({ length: n }, () => 'var("x", latex_name="x1")').join("\n");
  const cells = [{ id: "c0", code: "x=1", defines: true, reads: false }, { id: "c1", code, defines: true, reads: false }, { id: "c2", code: "print(x)", defines: false, reads: true }];
  const m = renameRedefinitions(cells, "x", new Set(["x", "var", "print", "latex_name"]), "sage", "ʹ");
  assert.equal(m?.get("c1"), 'xʹ2 = SR.var("x")\n' + Array.from({ length: n }, () => 'xʹ2 = SR.var("x", latex_name="x1")').join("\n"));
  // (8000 statements took about 7.5 s with the preparser's quadratic prefix check: a ratio, as above)
  assert.ok(scales((k) => 'x = var("x")\n' + Array.from({ length: k }, () => 'var("x", latex_name="x1")').join("\n")), "superlinear");
});

test("Sage var() with a string the text scan cannot read (raw, escaped, triple-quoted, concatenated) refuses where renaming reaches (#5629 1)", () => {
  const cellsOf = (codes: string[]) => codes.map((code, i) => { const a = analyzeCell(code, "c" + i, { mode: "sage" }); return { id: "c" + i, code, defines: a.defs.has("x"), soft: !!a.injects?.has("x"), reads: a.refs.has("x") }; });
  const taken = new Set(["x", "type", "var", "print"]);
  for (const arg of ["r'x'", "'\\170'", "'''x'''", "'' 'x'", "'x' ''"]) {
    const codes = ["x=1", "x=2", `print(type(var(${arg})).__name__, type(x).__name__)`];
    assert.equal(renameRedefinitions(cellsOf(codes), "x", taken, "sage", "ʹ"), null, arg);
  }
  // (every argument, and any argument the tree cannot read as strings, which may name it: TESTS review of #6380)
  for (const arg of ["'y','x'", "['x']", "('x',)", "f'x'", "'%s'%'x'", "str('x')", "n", "*['x']", "name='x'"]) {
    const codes = ["x=1", "n='x'", "x=2", `print(type(var(${arg})).__name__, type(x).__name__)`];
    assert.equal(renameRedefinitions(cellsOf(codes), "x", new Set([...taken, "n", "str", "name"]), "sage", "\u02b9"), null, arg);
  }
  assert.notEqual(renameRedefinitions(cellsOf(["x=1", "x=2", "print(var('y', 'z'), var(['w']), x)"]), "x", new Set([...taken, "y", "z", "w"]), "sage", "\u02b9"), null);
  // (Codex round 1 on #6380: a partial text match does not balance a missed call; a concatenation the scan reads
  // only in part refuses rather than binding a tuple; a line magic does not hide a call; a function's own var is not
  // Sage's)
  const t2 = new Set([...taken, "y", "show", "str", "time"]);
  assert.equal(renameRedefinitions(cellsOf(["x=1", "var('x' 'y')\nx=2\nprint(var(r'x'), x)", "print(x)"]), "x", t2, "sage", "\u02b9"), null);
  assert.equal(renameRedefinitions(cellsOf(["x=1", "x=2\nvar('x ' 'y')", "print(x)"]), "x", t2, "sage", "\u02b9"), null);
  assert.equal(renameRedefinitions(cellsOf(["x=1", "x=2", "%time 1+1\nprint(var(r'x'), x)"]), "x", t2, "sage", "\u02b9"), null);
  assert.equal(renameRedefinitions(cellsOf(["x=1", "x=2", "def show(var):\n    return var(r'x')\nprint(show(str), x)"]), "x", t2, "sage", "\u02b9")?.get("c2"), "def show(var):\n    return var(r'x')\nprint(show(str), x\u02b92)");
  // (Codex round 2 on #6380: a parenthesized string, a parenthesized var, a call inside an f-string; a comprehension's
  // own var; a magic-looking line inside a string; a function's var bound by a match capture or an except alias)
  const t3 = new Set([...taken, "show", "unused", "s", "str"]);
  for (const c of ["print(var(('x')), x)", "print((var)('x'), x)", 'print(f"{var(\'x\')}", x)', "def show():\n    unused = [var for var in []]\n    return var(r'x')\nprint(show(), x)"])
    assert.equal(renameRedefinitions(cellsOf(["x=1", "x=2", c]), "x", t3, "sage", "\u02b9"), null, c);
  assert.equal(renameRedefinitions(cellsOf(["x=1", "x=2", 's = """\n% done"""\nprint(var(r\'x\'))', "print(x)"]), "x", t3, "sage", "\u02b9"), null);
  for (const c of ["def show():\n    match str:\n        case var:\n            return var(r'x')\nprint(show(), x)", "def show():\n    try:\n        raise ValueError\n    except ValueError as var:\n        return var(r'x')\nprint(show(), x)"])
    assert.ok(renameRedefinitions(cellsOf(["x=1", "x=2", c]), "x", new Set(t3), "sage", "\u02b9")?.get("c2")?.endsWith("x\u02b92)"), c);
  // (a plain var('x') in a reading cell refuses, as before; var() of another name, in any spelling, does not)
  assert.equal(renameRedefinitions(cellsOf(["x=1", "x=2", "print(var('x'), x)"]), "x", taken, "sage", "ʹ"), null);
  assert.notEqual(renameRedefinitions(cellsOf(["x=1", "x=2", "print(var(r'y'), x)"]), "x", new Set([...taken, "y"]), "sage", "ʹ"), null);
});

test("a class in a function reading a name its body binds later, with keywords or bases: never the function's x; refused (#5580)", () => {
  const P = "\u02b9";
  const run = (codes: string[]) => {
    const cells = codes.map((code, i) => { const a = analyzeCell(code, "c" + i, { mode: "python" }); return { id: "c" + i, code, defines: a.defs.has("x"), reads: a.refs.has("x") }; });
    const taken = new Set(codes.flatMap((c) => [...c.matchAll(/[\p{L}_][\p{L}\p{N}\p{Mn}\p{Mc}_\u02b9]*/gu)].map((m) => m[0])));
    const m = renameRedefinitions(cells, "x", taken, "python", P);
    return m === null ? null : Object.fromEntries(m);
  };
  // (each cell also reads x at module level: a read only in such a class body is not yet a read for the dataflow, #10488)
  const empty = "class M(type):\n    __prepare__ = lambda *a: {}\n";
  // (the issue's cells: CPython prints 2, the module's x, which keeping the name in the body would not)
  assert.equal(run(["x=1", "x=2", empty + "def f(x):\n    class C(metaclass=M):\n        print(x)\n        x=3\nf(x+7)"]), null);
  // (the metaclass inherited through a base; a plain base or `metaclass=type`, refused as well)
  assert.equal(run(["x=1", "x=2", empty + "class B(metaclass=M): pass\ndef f(x):\n    class C(B):\n        print(x)\n        x=3\nf(8)\nprint(x)"]), null);
  assert.equal(run(["x=1", "x=2", "def f(x):\n    class C(object):\n        print(x)\n        x=3\nf(8)\nprint(x)"]), null);
  assert.equal(run(["x=1", "x=2", "def f(x):\n    class C(metaclass=type):\n        y = x\n        x=3\nf(8)\nprint(x)"]), null);
  // (a read the class body evaluates: a method's default and a comprehension's first iterable)
  assert.equal(run(["x=1", "x=2", "def f(x):\n    class C(object):\n        def g(self, v=x): return v\n        x=3\nf(8)\nprint(x)"]), null);
  assert.equal(run(["x=1", "x=2", "def f(x):\n    class C(object):\n        y = [i for i in x]\n        x=3\nf([8])\nprint(x)"]), null);
  // (not in a function with its own x: the module's, renamed as on master (CPython prints 2 2); a base's metaclass
  // preparing the name is not seen there, as before, final review of #10604, 3)
  assert.equal(run(["x=1", "x=2", "class C(object):\n    y=x\n    x=3\nprint(C.y, x)"])?.c2, `class C(object):\n    y=x${P}2\n    x=3\nprint(C.y, x${P}2)`);
  assert.equal(run(["x=1", "x=2", "def f():\n    class C(object):\n        print(x)\n        x=3\nf()\nprint(x)"])?.c2, `def f():\n    class C(object):\n        print(x${P}2)\n        x=3\nf()\nprint(x${P}2)`);
  // (a function written before the definition and called there may be called again after it: refused, as for a class
  // without bases; keeping the name would read the first x from a later call, review 3)
  assert.equal(run(["x=1", "def f(x):\n    class C(object):\n        print(x)\n        x=3\nf(8)\nx=2", "f(8)\nprint(x)"]), null);
  assert.equal(run(["x=1", "def f(x):\n    class C:\n        print(x)\n        x=3\nf(8)\nx=2", "print(x)"]), null);
  // renamed or kept as before: a class without keywords or bases (the module's x); a name the body does not bind (the
  // function's); a read after the body binds it (the class's); a method body's read (the function's)
  assert.equal(run(["x=1", "x=2", "def f(x):\n    class C:\n        print(x)\n        x=3\nf(x)"])?.c2, `def f(x):\n    class C:\n        print(x${P}2)\n        x=3\nf(x${P}2)`);
  assert.equal(run(["x=1", "x=2", "def f(x):\n    class C(object):\n        y = x\n    return C.y\nprint(f(8), x)"])?.c2, `def f(x):\n    class C(object):\n        y = x\n    return C.y\nprint(f(8), x${P}2)`);
  assert.equal(run(["x=1", "x=2", "def f(x):\n    class C(object):\n        x=3\n        y = x\n    return C.y\nprint(f(8), x)"])?.c2, `def f(x):\n    class C(object):\n        x=3\n        y = x\n    return C.y\nprint(f(8), x${P}2)`);
  assert.equal(run(["x=1", "x=2", "def f(x):\n    class C(metaclass=type):\n        def g(self): return x\n        x=3\n    return C().g()\nprint(f(8), x)"])?.c2, `def f(x):\n    class C(metaclass=type):\n        def g(self): return x\n        x=3\n    return C().g()\nprint(f(8), x${P}2)`);
  // (a class with bases reading a name it does not bind: the module's, renamed as before)
  assert.equal(run(["x=1", "x=2", "class C(object):\n    y = x\nprint(C.y)"])?.c2, `class C(object):\n    y = x${P}2\nprint(C.y)`);
});

test("an annotation in a class body is read when asked for, from the class's namespace as it then is (Codex review of #10604, 2)", () => {
  const P = "\u02b9";
  const run = (codes: string[]) => {
    const cells = codes.map((code, i) => { const a = analyzeCell(code, "c" + i, { mode: "python" }); return { id: "c" + i, code, defines: a.defs.has("x"), reads: a.refs.has("x") }; });
    const taken = new Set(codes.flatMap((c) => [...c.matchAll(/[\p{L}_][\p{L}\p{N}\p{Mn}\p{Mc}_\u02b9]*/gu)].map((m) => m[0])));
    const m = renameRedefinitions(cells, "x", taken, "python", P);
    return m === null ? null : Object.fromEntries(m);
  };
  // (a method's annotation naming what the class binds after it: the class's, kept (CPython prints 3), with bases or
  // not (the latter was renamed, and read the module's), in a function or not)
  const g = "def g(self) -> x: pass\n";
  for (const head of ["class C(object):", "class C:"]) {
    const c = "def f(x):\n    " + head + "\n        " + g + "        x=3\n        print(g.__annotations__['return'])\nf(8)\nprint(x)";
    assert.equal(run(["x=1", "x=2", c])?.c2, c.replace(/print\(x\)$/, `print(x${P}2)`));
  }
  assert.equal(run(["x=1", "x=2", "class C:\n    def g(self, v: x): pass\n    x=3\nprint(x)"])?.c2, `class C:\n    def g(self, v: x): pass\n    x=3\nprint(x${P}2)`);
  assert.equal(run(["x=1", "x=2", "class C:\n    y: x\n    x=3\nprint(C.__annotations__, x)"])?.c2, `class C:\n    y: x\n    x=3\nprint(C.__annotations__, x${P}2)`);
  // (a name the class does not bind: the module's, renamed as before; bound in one branch only: refused)
  assert.equal(run(["x=1", "x=2", "class C:\n    def g(self) -> x: pass\nprint(x)"])?.c2, `class C:\n    def g(self) -> x${P}2: pass\nprint(x${P}2)`);
  assert.equal(run(["x=1", "x=2\nk=0", "class C:\n    def g(self) -> x: pass\n    if k: x=3\nprint(x)"]), null);
  // (asked for in the body before the class binds it: `g.__annotations__` there evaluates and keeps them, the module's
  // x (CPython prints 2 2), final review of #10604, 1)
  assert.equal(run(["x=1", "x=2", "class C:\n    def g(self) -> x: pass\n    print(g.__annotations__['return'])\n    x=3\nprint(x)"])?.c2, `class C:\n    def g(self) -> x${P}2: pass\n    print(g.__annotations__['return'])\n    x=3\nprint(x${P}2)`);
  // (where the body may ask for them before or after, through the def's name otherwise, locals() or a decorator:
  // refused (`h = g` then `C.h.__annotations__` reads 3, which the module's name would not))
  assert.equal(run(["x=1", "x=2", "class C:\n    def g(self) -> x: pass\n    h = g\n    x=3\nprint(C.h.__annotations__['return'], x)"]), null);
  // (bound the same at the def and at the class's end, not where they are asked for)
  assert.equal(run(["x=1", "x=2", "debug=False\nclass C:\n    def g(self) -> x: pass\n    x=3\n    if not debug: a=g.__annotations__\n    del x\nprint(C.g.__annotations__['return'], x)"]), null);
  // (asked for only maybe, or later: refused too, #15416)
  for (const ask of ["if debug: print(g.__annotations__)", "debug and print(g.__annotations__)", "print(g.__annotations__) if debug else 0", "f = lambda: g.__annotations__", "for i in []: g.__annotations__", "0 < debug < len(g.__annotations__)", "[g.__annotations__ for i in []]", "print((x := 4), g.__annotations__)"])
    assert.equal(run(["x=1", "x=2", `debug=False\nclass C:\n    def g(self) -> x: pass\n    ${ask}\n    x=3\nprint(C.g.__annotations__['return'], x)`]), null, ask);
  for (const ask of ["a = g.__annotations__ and 1", "if g.__annotations__: pass", "assert g.__annotations__", "for i in g.__annotations__: pass"])
    assert.notEqual(run(["x=1", "x=2", `class C:\n    def g(self) -> x: pass\n    ${ask}\n    x=3\nprint(x)`]), null, ask);
  assert.equal(run(["x=1", "x=2", "class C:\n    def g(self) -> x: pass\n    print(len(locals()))\n    x=3\nprint(x)"]), null);
  assert.equal(run(["x=1", "x=2", "class C:\n    @staticmethod\n    def g() -> x: pass\n    x=3\nprint(C.g.__annotations__['return'], x)"]), null);
});
