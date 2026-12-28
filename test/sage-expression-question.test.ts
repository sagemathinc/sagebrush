// Whether a value is symbolic is asked in one place, _parents._is_expression, which doesn't load the symbolic ring
// (lib/_sage_expr.py, some MB of heap): _sage_expr registers its class there as it defines it, so before that nothing
// is symbolic.  Magma mode's start and Python's `import sage_all` leave the module to the first use of one of its names.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(__dirname, "..", "src", "cli.js");
const LIB = join(__dirname, "..", "..", "lib");
const LOADED = `"_sage_expr" in __import__("sys").modules`;

function run(args: string[], cwd?: string) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", timeout: 120_000, cwd });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return r.stdout;
}

test("no file of the library asks isinstance(x, Expression) another way", () => {
  // (the symbolic ring's own files have the class; sympy's Expr and the ast module's are other classes)
  const own = /^(_sage_expr\w*|_sage_logforms|_ast_unparse|ast)\.py$/;
  const asks = (names: string) => new RegExp(String.raw`\bisinstance\s*\((?:[^()\n]|\([^()\n]*\)|\((?:[^()\n]|\([^()\n]*\))*\))*?,\s*(?:\((?:[^()\n]|\([^()\n]*\))*)?(?:[\w.]+(?:\(\))?\.)?(?:${names})(?!\w)`);
  const CLASS = asks(String.raw`_Expr|Expression|_sage_expr_type\(\)`);
  // the lines of a file's text that ask so, by the class's own names or by one the file gives it: from _sage_expr import
  // Expression as _E, or E = _sage_expr.Expression
  const found = (text: string) => {
    const given = [...text.matchAll(/\bExpression\s+as\s+(\w+)|^\s*(\w+)\s*=\s*(?:\w+\.)*Expression\s*(?:#.*)?$/gm)].map((m) => m[1] ?? m[2]);
    const other = given.length ? asks([...new Set(given)].join("|")) : null;
    return text.split("\n").map((l, i) => ({ l: l.trim(), n: i + 1 })).filter(({ l }) => CLASS.test(l) || other?.test(l));
  };
  const bad: string[] = [];
  for (const f of readdirSync(LIB).filter((f) => f.endsWith(".py") && !own.test(f)))
    for (const { l, n } of found(readFileSync(join(LIB, f), "utf8"))) bad.push(`${f}:${n}: ${l}`);
  assert.deepEqual(bad, [], "use _parents._is_expression(x)");
  // (what the pattern finds)
  for (const l of ["if isinstance(x, _Expr):", "isinstance(f(a)[0], (int, _Fraction, _sa()._Expr))", "isinstance(t, _sage_expr.Expression)", "isinstance(o, _sage_expr_type())", "isinstance(x, sa._Expr)"]) assert.match(l, CLASS);
  for (const l of ["isinstance(x, (int, float)) or _is_expression(x)", "isinstance(x, SymbolicExpressionRing)", 'type(x).__name__ == "Expression"']) assert.doesNotMatch(l, CLASS);
  for (const [given, l] of [["    from _sage_expr import Expression as _E", "if isinstance(x, _E):"], ["    from _sage_expr import SR, Expression as _E, var", "return isinstance(x, (int, _E))"], ["E = _sage_expr.Expression", "isinstance(f(x), E)"]])
    assert.deepEqual(found(`${given}\n    ${l}\n`), [{ l, n: 2 }], given);
  assert.deepEqual(found("from _sage_expr import Expression as _E\nisinstance(x, _Ext)\nisinstance(x, int) and _E(x)\n"), []);
});

test("Magma mode: the start, factoring, primes and powers leave the symbolic ring unloaded", () => {
  assert.equal(run(["-c", `import _magma\nprint(${LOADED})\n_magma.Factorization(12)\n_magma.PrimesUpTo(20)\nprint(_magma._sa.QQ(1)/4 ** 2, ${LOADED})`]), "False\n1/16 False\n");
});

test("Python mode: sage_all's symbolic names load at their first use, the objects Sage mode has", () => {
  assert.equal(run(["-c", `
import sage_all as s
print(${LOADED})
print(s.QQ(4).sqrt(), s.QQ(2).sqrt(), s.I**2, s.i is s.I, s.x + 1, s.sum(s.x, s.x, 1, 3), s.LatexExpr.__name__)
from sage_all import *
import _sage_expr as E
print(all(globals()[n] is getattr(E, n) for n in ("x", "sin", "SR", "oo", "Infinity", "latex", "var", "floor")), i is E.I)
`]), "False\n2 sqrt(2) -1 True x + 1 6 LatexExpr\nTrue True\n");
});

test("Python mode: sage_all's functions reach the symbolic names they use, first thing", () => {
  // (each in a session of its own: the first loads the ring for the rest.  scripts/sage_names.py --check looks for the
  // names that nothing binds)
  const rows: [string, string][] = [
    ["s.Primes().cardinality()", "+Infinity"],
    ["s.QQ(0).valuation(2)", "+Infinity"],
    ["s.factorial(s.QQ(5)/2)", "15/8*sqrt(pi)"],
    ["s.factorial(s.QQ(1)/3)", "gamma(4/3)"],
    ["s.factorial(5, hold=True)", "factorial(5)"],
    ["s.valuation(s.RR['x'](0), s.RR['x'].gen())", "+Infinity"],
  ];
  for (const [code, want] of rows) assert.equal(run(["-c", `import sage_all as s\nprint(${code})`]), `${want}\n`, code);
});

test("Python mode: the norm of a rational number leaves the symbolic ring unloaded", () => {
  assert.equal(run(["-c", `import sage_all as s\nprint(s.norm(s.QQ(2)), s.norm(s.QQ(-3)/4), ${LOADED})`]), "2 -3/4 False\n");
});

test("Sage mode has the symbolic ring from its start, its names bound", () => {
  assert.equal(run(["--sage", "-c", `print(${LOADED}, all(n in globals() for n in ("x", "i", "I", "sin", "oo", "SR", "LatexExpr")), x^2 + i)`]), "True True x^2 + I\n");
});

test("a pickle of symbolic values, loaded first thing in Python, Magma and Sage mode", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-expr-"));
  try {
    const p = JSON.stringify(join(dir, "v.pickle"));
    run(["--sage", "-c", `import pickle\nwith open(${p}, "wb") as f: pickle.dump([x^2 + 1, sqrt(2), oo, matrix([[x]])], f)`]);
    const read = `import pickle\nwith open(${p}, "rb") as f: v = pickle.load(f)\nimport _parents\nprint(v, [_parents._is_expression(a) for a in v], v[0] + 1)`;
    const want = "[x^2 + 1, sqrt(2), +Infinity, [x]] [True, True, True, False] x^2 + 2\n";
    assert.equal(run(["-c", `import sage_all\n${read}`]), want, "Python");
    assert.equal(run(["-c", `import _magma\n${read}`]), want, "Magma mode's library");
    assert.equal(run(["--sage", "-c", read]), want, "Sage");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("while _sage_expr is half loaded, and beside a person's own _sage_expr.py: an answer, never an error", () => {
  assert.equal(run(["-c", `
import sys, types, _parents, sage_all
sys.modules["_sage_expr"] = types.ModuleType("_sage_expr")   # as while it is being imported: no Expression yet
print(_parents._is_expression(3), sage_all.factor(12), sage_all.QQ(1)/2 ** 3)
del sys.modules["_sage_expr"]
print(_parents._is_expression(sage_all.x), _parents._is_expression("x"))
`]), "False 2^2 * 3 1/8\nTrue False\n");
  const dir = mkdtempSync(join(tmpdir(), "sb-expr-"));
  try {
    writeFileSync(join(dir, "_sage_expr.py"), "class Expression: pass\nmine = Expression()\n");
    writeFileSync(join(dir, "main.py"), "import _sage_expr, _parents, sage_all\nm = getattr(_sage_expr, 'mine', None)\nprint(_parents._is_expression(m), sage_all.factor(12))\n");
    assert.equal(run([join(dir, "main.py")], dir), "False 2^2 * 3\n");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
