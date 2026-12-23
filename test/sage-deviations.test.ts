import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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

test("factor of NaN and of an infinity: no factorization, as for 0 (Sage 10.10 has them as units)", () => {
  // [input, Sage 10.10's answer, Sagebrush's]
  const rows = [
    ["RR('NaN')", "NaN", "factorization of NaN is not defined"],
    ["RDF('NaN')", "NaN", "factorization of NaN is not defined"],
    ["float('nan')", "NaN", "factorization of NaN is not defined"],
    ["CC(RR('NaN'))", "NaN", "factorization of NaN is not defined"],
    ["RR(oo)", "+infinity", "factorization of +infinity is not defined"],
    ["RDF(oo)", "+infinity", "factorization of +infinity is not defined"],
    ["float('inf')", "+infinity", "factorization of +infinity is not defined"],
    ["RealField(100)(oo)", "+infinity", "factorization of +infinity is not defined"],
    ["RR(-oo)", "-infinity", "factorization of -infinity is not defined"],
  ];
  const src = `for x in [${rows.map(r => r[0]).join(", ")}]:
    try:
        print(factor(x))
    except ArithmeticError as e:
        print(e)
    # the proof: a unit's product with its inverse is 1
    assert parent(x) in (float, CC) or not x * x^-1 == 1
`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), rows.map(r => r[2]));
  rows.forEach(r => assert.notEqual(r[1], r[2]));
});

test("euler_phi of a complex number that isn't real is refused (Sage 10.10 orders it by its real part)", () => {
  // [input, Sage 10.10's answer, Sagebrush's]
  const rows = [
    ["CC(0, 1)", "1", "PariError: incorrect type in eulerphi (t_COMPLEX)"],
    ["CDF(0, 1)", "1", "PariError: incorrect type in eulerphi (t_COMPLEX)"],
    ["CC(-3, 5)", "0", "PariError: incorrect type in eulerphi (t_COMPLEX)"],
    ["CC(RR('NaN'))", "0", "ValueError: cannot convert NaN or infinity to Pari float"],
    ["CC(1, RR('NaN'))", "1", "ValueError: cannot convert NaN or infinity to Pari float"],
    ["CDF(0, RDF('NaN'))", "0", "PariError: overflow in dbltor [NaN or Infinity]"],
    ["CDF(1, RDF(oo))", "1", "PariError: overflow in dbltor [NaN or Infinity]"],
    ["__import__('numpy').complex128(1 + 1j)", "1", "PariError: incorrect type in eulerphi (t_COMPLEX)"],
  ];
  const src = `for x in [${rows.map(r => r[0]).join(", ")}]:
    try:
        print(euler_phi(x))
    except Exception as e:
        print(type(e).__name__ + ":", e)
`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), rows.map(r => r[2]));
  rows.forEach(r => assert.notEqual(r[1], r[2]));
});

test("is_squarefree is False for NaN and the infinities, which aren't units (Sage 10.10: True)", () => {
  const xs = ["RR('NaN')", "RR(oo)", "RDF('NaN')", "RDF(-oo)", "float('nan')", "CC(1, RR('NaN'))", "CDF(1, RDF('NaN'))", "CC(RR(oo))"];
  const src = `print([is_squarefree(x) for x in [${xs.join(", ")}]])`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(out.trim(), `[${xs.map(() => "False").join(", ")}]`);
});
