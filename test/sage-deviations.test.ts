import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preparse } from "../src/sagepre";

// The documented deviations from Sage (design/sage-deviations.md), pinned with both texts: a change to any of these
// lines is a change to that list.

test("solver='GLPK' never overspends a budget (Sage 10.10's GLPK does, by its integer tolerance)", () => {
  const src = [
    "def best(row, cap=1):",
    "    p = MixedIntegerLinearProgram(solver='GLPK'); v = p.new_variable(binary=True); x, y = v[0], v[1]",
    "    p.set_objective(3*x + y); p.add_constraint(row[0]*x + row[1]*y <= row[2]); p.set_max(y, cap)",
    "    return p.solve()",
    "print(best((20.0001, 15, 35)), best((1000.005, 500, 1000)), best((0.01000009, 0.005, 0.01)), best((1000.01, 750, 1000), 0))",
    "p = MixedIntegerLinearProgram(solver='GLPK'); x = p.new_variable(binary=True)[0]; p.set_min(p[0], 0)",
    "p.set_objective(x); p.add_constraint(x + p[0] <= 1 - 1/10^5); print(p.solve())",
    "# every small budget against all four selections, in exact arithmetic",
    "from itertools import product",
    "def exact(a, b, c):",
    "    a, b, c = [QQ(RR(t).exact_rational()) for t in (a, b, c)]",
    "    return max(3*i + j for i, j in product((0, 1), repeat=2) if a*i + b*j <= c)",
    "rows = [(m + i/10^k, m/2, m*n/2) for m in (1, 20, 1000, 4096) for k in (2, 3, 4, 5) for i in (0, 1, 3) for n in (1, 2, 3)]",
    "print(len(rows), [r for r in rows if best(r) != exact(*r)])",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(out, "3.0 1.0 1.0 0.0\n0.0\n144 []\n"); // Sage 10.10's first two lines: 4.0 3.0 3.0 3.0 and 1.0
});

test("a literal after a comment inside an f-string field is preparsed (Sage 10.10 leaves it, which is invalid Python)", () => {
  const src = "f'''{1.5 # := comment\n + 2r}'''";
  const sage = "f'''{RealNumber('1.5') # := comment\n + 2r}'''"; // Sage 10.10's preparse(src)
  const sagebrush = "f'''{RealNumber('1.5') # := comment\n + 2}'''";
  assert.equal(preparse(src), sagebrush);
  assert.notEqual(preparse(src), sage);
});

function runSage(src: string): string {
  const file = join(mkdtempSync(join(tmpdir(), "sb-dev-")), "t.sage");
  writeFileSync(file, src);
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--sage", file], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("the parent of an empty sum is Integer Ring (Sage 10.10: Python's int, a type apart from Integer)", () => {
  assert.equal(runSage("print(parent(sum([])), sum([]) == 0, sum([]) in ZZ, parent(sum([])/2))\n"),
    "Integer Ring True True Rational Field\n"); // Sage 10.10: <class 'int'> True True Rational Field
});

test("membership in a ring depends on the value alone", () => {
  const out = runSage(`K = QuadraticField(5, 'a'); t, u = var('t,u')
print(1.23456789 in QQ, 1.23456789 in K, (1.23456789 + 0) in QQ)
print(I*I in K['x'], SR(-1) in K['x'], u in K['t'])
`);
  assert.equal(out, "True True True\nTrue True False\n"); // Sage 10.10: False False True, False True NotImplementedError
});

test("equal terms of a polynomial over an inexact field are added", () => {
  const out = runSage(`P = RR['x,y']; x = P.gen(0)
print(P({(1, 0): 1, (1,): -1}).is_zero(), P({(1,): 1, (1, 0): 2}) == 3*x, P({(1,): 1, (1, 0): 2})(1, 1))
`);
  assert.equal(out, "True True 3.00000000000000\n"); // Sage 10.10: False False 3.00000000000000
});

test("algebraic numbers and exact constants: the values Sage 10.10 refuses or gives without the modulus", () => {
  // [input, Sage 10.10, Sagebrush]
  const rows: [string, string, string][] = [
    ["pow(t, -1, t^2 + 1)", "1/t", "-t"],
    ["pow(t, -2, t^2 + 1)", "1/t^2", "-1"],
    ["pow(t, -1, t)", "1/t", "ZeroDivisionError"],
    ["pow(t - 1, -1, t^2 - 1)", "1/(t - 1)", "ZeroDivisionError"],
    ["pow(t, -1, AA['t'](1))", "1/t", "0"],
    ["(AA['t'](2^21 + 1) == RealField(20)(2^21 + 1), RealField(20)(2^21 + 1) == 2^21)", "(True, True)", "(False, True)"],
    ["(AA['t'](1/2^1100) == RDF(1/2^1100), RDF(1/2^1100) == 0)", "(True, True)", "(False, True)"],
    ["(AA['t'](10^400) == RDF(10^400), RDF(10^400))", "(True, +infinity)", "(False, +infinity)"],
    ["Integer((sqrt(2) + 1)^2 - 2*sqrt(2))", "TypeError", "3"],
    ["Integer(log(12)/log(2) - log(3)/log(2))", "TypeError", "2"],
    ["Integer(Decimal('2'))", "TypeError", "2"],
    ["Integer(Fraction(4, 2))", "TypeError", "2"],
    ["SR('golden_ratio')", "golden_ratio", "1/2*sqrt(5) + 1/2"],
    ["SR('log2')", "log2", "log(2)"],
    ...["catalan", "khinchin", "glaisher", "twinprime", "mertens"].map((n): [string, string, string] => [`SR('${n}')`, n, "NotImplementedError"]),
  ];
  const src = "from decimal import Decimal\nfrom fractions import Fraction\nt = AA['t'].gen()\n" +
    rows.map(([s]) => `try:\n    print(${s})\nexcept Exception as e:\n    print(type(e).__name__)\n`).join("");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(out.trimEnd().split("\n"), rows.map((r) => r[2]));
  for (const [s, sage, ours] of rows) assert.notEqual(sage, ours, s);
});
