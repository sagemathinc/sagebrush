import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
    ["Integer(Fraction(4, 2))", "TypeError", "2"],
    ["SR('golden_ratio')", "golden_ratio", "1/2*sqrt(5) + 1/2"],
    ...["catalan", "khinchin", "glaisher", "twinprime", "mertens"].map((n): [string, string, string] => [`SR('${n}')`, n, "NotImplementedError"]),
  ];
  const src = "from fractions import Fraction\nt = AA['t'].gen()\n" +
    rows.map(([s]) => `try:\n    print(${s})\nexcept Exception as e:\n    print(type(e).__name__)\n`).join("");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(out.trimEnd().split("\n"), rows.map((r) => r[2]));
  for (const [s, sage, ours] of rows) assert.notEqual(sage, ours, s);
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

// (the runs share one process: a Sage-mode start is the slow part)
test("exact answers where Sage 10.10 gives none, or one that is not right", () => {
  const src = [
    "import math",
    "def show(f):",
    "    try:",
    "        print(f())",
    "    except Exception as e:",
    "        print(type(e).__name__)",
    "f = AA['t'].gen()^2 - 2; g = f.change_ring(QQbar)",
    "show(lambda: (f == g, g in {f}, len({f, g})))",
    "t = AA['t'].gen()",
    "show(lambda: pow(t, -2, t^2 + 1))",
    "show(lambda: EllipticCurve('960d1').rank_bounds())",
    "show(lambda: IntegerListsLex(3, min_part=1, length=2)([3/2, 3/2]))",
    "A = matrix(SR, 1, 1); A[:,:] = [['2asin(x)']]",
    "show(lambda: A[0,0].subs(x=1))",
    "show(lambda: abs(numerical_integral(math.sqrt, 0, 1)[0] - 2/3) < 1e-8)",
    "p = MixedIntegerLinearProgram(solver='GLPK'); p.set_integer(p[0]); p.set_max(p[0], 1.5); p.set_objective(p[0])",
    "show(p.solve)",
    "show(lambda: Permutations(3, 4).unrank(0))",
    "show(lambda: SR('log(x)').subs(x=RDF(0)))",
    "show(lambda: SR('log(x)').subs(x=RR(0)))",
    "show(lambda: SR('log(conjugate(x))').subs(x=RR(0)))",
    "G = EllipticCurve(GF(2), [0,0,1,1,1]).abelian_group(); y = list(G)[0]",
    "show(lambda: G(y.element()) == y)",
    "show(lambda: arg(RealField(60, rnd='RNDU')(-1)))",
    "R = QQ[['t']]; t = R.gen()",
    "show(lambda: matrix(2, 2, O(t^2)).list())",
    "show(lambda: sigma(12, 1/2) - sum(sqrt(d) for d in divisors(12)))",
    "show(lambda: CuspForms(1, 24).new_subspace().dimension())",
    "show(lambda: GF(9, 'b')['x']({2: '1/2'}))",
    "show(lambda: N((1 + 1/10^40)^pi - 1))",
    "show(lambda: N(log_gamma(1 - cos(10^-12))))",
    "show(lambda: N(psi(1 - cos(10^-12))))",
    "X = QQ['X'].gen(); K = NumberField(X^2 - 2, 'u'); u = K.gen(); L = K.extension(X^2 - 3, 'v')",
    "show(lambda: matrix(L, [[u, 1], [0, -u]]).jordan_form().list())",
    "show(lambda: QQ(7.450580596923828e-9))",
    "show(lambda: QQ['x,y']({(2^32,0): 1}))",
    "show(lambda: GF(9, 'b')('1/2'))",
    "show(lambda: GF(2^17, 'e')([1, 2]))",
    "show(lambda: GF(7)['x']({1: 2^63}))",
    "show(lambda: Zmod(8)['x']({1: 10^30}))",
    "show(lambda: GF(65536, 'a')(['1', SR(QQ(1)/3)]))",
    "z = var('z'); assume(0 < z)",
    "show(lambda: z.is_real())",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  const sage = ["(True, False, 2)", "1/t^2", "(0, 2)", "[3/2, 3/2]", "2*asin(1)", "False", "MIPSolverException", "UnboundLocalError", "NaN + NaN*I", "NaN + NaN*I", "NaN + NaN*I", "TypeError", "3.1415926535897932", "[0, 0, 0, 0]", "TypeError", "NotImplementedError", "0", "0.000000000000000", "NaN + NaN*I", "NaN", "[-u, 0, 0, u]", "134217728/18014398509481985", "OverflowError", "0", "e^2 + 1", "OverflowError", "OverflowError", "TypeError", "False"]; // Sage 10.10's lines
  const sagebrush = ["(True, True, 1)", "-1", "(0, 0)", "TypeError", "pi", "True", "1.0", "ValueError", "-infinity", "-infinity", "-infinity", "True", "3.1415926535897933", "[O(t^2), 0, 0, O(t^2)]", "0", "2", "2*x^2", "3.14159265358979e-40", "55.9551894124170", "-2.00000000000000e24", "[u, 0, 0, -u]", "1/134217728", "x^4294967296", "2", "1", "x", "0", "a + 1", "True"];
  assert.deepEqual(out.trim().split("\n"), sagebrush);
  // (every line differs from Sage's)
  assert.deepEqual(sagebrush.flatMap((l, i) => (l === sage[i] ? [i] : [])), []);
});

test("series whose coefficients are series keep O(s^n), and exp and log over Zmod(n) (Sage 10.10 drops it, or refuses)", () => {
  const src = [
    "def show(f):",
    "    try: print(f())",
    "    except Exception as e: print(type(e).__name__)",
    "S.<s> = QQ[[]]; R.<y> = PowerSeriesRing(S); f = R([1, O(s^3)], 4)",
    "Z.<m> = PowerSeriesRing(Zmod(8)); U.<v> = PowerSeriesRing(ZZ['u']); T = PowerSeriesRing(ZZ[['s']], 'y')",
    "D = PowerSeriesRing(R, 'd'); L.<w> = LaurentSeriesRing(S); c = ZZ[['s']].0",
    "show(lambda: f)",
    "show(lambda: f - f)",
    "show(lambda: R([O(s^3), 1], 4)^2)",
    "show(lambda: R([s + O(s^3), 1]) == R([s, 1]))",
    "show(lambda: 1/R([O(s^3), 1], 4))",
    "show(lambda: D([y, 1], 4)(s))",
    "show(lambda: (1/w + O(w^2))(s))",
    "show(lambda: L([O(s^4), 1], 0, 1).sqrt())",
    "show(lambda: (1 + 4*m).log(4))",
    "show(lambda: (2*m).exp(3))",
    "show(lambda: 1/R([s, 1], 2))",
    "show(lambda: s/R([s, 1], 2))",
    "show(lambda: (1/w)(R([s, 1], 2)))",
    "show(lambda: (1/w)(R([0, s])))",
    "show(lambda: R([s^2, 1], 2).sqrt())",
    "show(lambda: T([0, 1]).integral())",
    "show(lambda: T([0, c]).exp(3))",
    "show(lambda: T([1, c]).log(3))",
    "show(lambda: (1 + s + O(s^3))(T.0))",
    "show(lambda: (v + O(v^3)).exp())",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [
    "1 + O(s^3)*y + O(y^4)",
    "O(s^3)*y + O(y^4)",
    "O(s^6) + O(s^3)*y + y^2 + O(y^4)",
    "True",
    "ZeroDivisionError",
    "TypeError",
    "s^-1 + O(s^2)",
    "TypeError",
    "4*m + O(m^4)",
    "1 + 2*m + 2*m^2 + O(m^3)",
    "s^-1 + (-s^-2)*y + O(y^2)",
    "1 + (-s^-1)*y + O(y^2)",
    "s^-1 + (-s^-2)*y + O(y^2)",
    "(s^-1)*y^-1",
    "s + (1/2*s^-1)*y + O(y^2)",
    "1/2*y^2",
    "1 + s*y + 1/2*s^2*y^2 + O(y^3)",
    "s*y - 1/2*s^2*y^2 + O(y^3)",
    "1 + y + O(y^3)",
    "1 + v + 1/2*v^2 + O(v^3)",
  ]);
  // Sage 10.10: 1 + O(y^4); O(y^4); O(s^3)*y + y^2 + O(y^5); False; y^-1 + O(y^2); s + O(s^4) + y; s^-1 + O(w^3);
  // O(w^1); ZeroDivisionError twice; ValueError three times; TypeError; ValueError; TypeError five times.
});

test("integrals at assumed values, bounds by keyword, and N past a singular end and a narrow peak", () => {
  const src = [
    "var('a b')",
    "assume(a == 0); print(integral(exp(a*x), x), integral(cos(a*x), x)); forget()",
    "assume(a == b); print(integral(1/((x - a)*(x - b)), x)); forget()",
    "f(x) = x^2; print(f.integral(x, a=0, b=1))",
    "print(integral(1/x, x, 0, 1, 'sympy', True))",
    "print('%.12g' % N(integral(1/sqrt(sin(x)), x, 0, 1)))",
    "print('%.8g' % N(integral(1/(1 + (x - 1000)^4)/(1 + log(x)), x, 1, oo)))",
    "print('%.12g' % N(integrate(exp(-x^2)*log(x), x, 4, oo)))",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" }).trim().split("\n");
  // Sage 10.10: e^(a*x)/a sin(a*x)/a; log(-a + x)/(a - b) - log(-b + x)/(a - b); TypeError; +Infinity; 2.03480529787; 2.2344166e-09; 1.93338823835e-08
  assert.deepEqual(out, ["x x", "1/(b - x)", "1/3", "integrate(1/x, x, 0, 1)", "2.03480531921", "0.28091937", "1.93338823006e-08"]);
});

test("the moments of a Gaussian with log(x) don't cancel far out (#26734)", () => {
  const src = [
    "def row(c, r, a, b): v = integrate(c*exp(-r*x^2)*log(x), x, a, b).n(); print('%.13g %s' % (v, v.prec()))",
    "row(1, 1, 4, 5); row(1, 1, 6, 7); row(1, 1, 9, 11); row(1, 1, 2, 6)",
    "row(10^100, 1, 27, 28)", // (exp(-27^2) taken out: the plain integrand is almost 0 in doubles)
    "row(10^16, 10^32, 1/10^17, 1)", // (a narrow peak at the lower end: the closed form has it)
    "row(1, 1, 3, 3 + 1/10^6)", // (the width isn't the difference of the ends as doubles)
    "row(1, 1, 9/10, 11/10)", // (log(x) changes sign)
    "try: integrate(exp(-x^2)*log(x), x, 9, 9 + 1/10^16).n()",
    "except NotImplementedError as e: print(str(e)[-43:])",
  ].join("\n");
  // (mpmath, 50 digits, exp(-r*a^2) taken out)
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" }).trim().split("\n");
  // (Sage 10.10: 1.93316631591500e-8, 2.22044604925031e-16 and -4.44089209850063e-16 for the first three)
  assert.deepEqual(out, ["1.933166360343e-08 53", "3.44258632116e-17 53", "8.078018626869e-37 53", "0.003270707235438 53", "1.529986018313e-218 53",
    "-29.51858943227 53", "1.355791411422e-10 53", "-0.0006142372437373 53", "in double precision its ends are one number"]);
});

test("an unevaluated integral has the digits asked for, or refuses, by every way of asking; the precision goes to every constant", () => {
  const refused = ["I.n(100)", "I.n(55)", "I.n(digits=16)", "N(I, 100)", "N(I, digits=30)", "numerical_approx(I, 100)", "(1 + I).n(100)", "sin(I).n(100)", "abs(I).n(100)",
    "max_symbolic(I, 1).n(100)", "(t + I).n(100)", "(I == 1).n(100)", "RealField(100)(I)", "ComplexField(100)(I)", "RealField(100)(1 + I)", "vector([I, 1]).n(100)"];
  const src = [
    "t, k = var('t k'); I = integrate(x*erf(x), x, 0, 2, hold=True); J = integrate(sin(sin(x)), x, 0, 2); S = sum(1/(k^2 + sqrt(k)), k, 1, oo)",
    "def T(f):",
    "    try: return f()",
    "    except (NotImplementedError, TypeError) as e: return type(e).__name__ + ' ' + str(e)",
    ...refused.map((s) => `print(T(lambda: ${s}))`),
    "print(J.n(), J.n(53), J.n(digits=15), N(J, digits=15), RealField(30)(J), integrate(sin(sin(x)), x, 2, 2, hold=True).n(100))",
    "print(J.n(100), N(J, digits=30), RealField(100)(J), ComplexField(100)(J + i), (J - 5/4).n(100), (t + J).n(100), integrate(sin(sin(x)), x, 2, 0).n(100))",
    "print(integrate(x^(-9/10), x, 0, 1, hold=True).n(100), integrate(exp(-x^2), x, -oo, oo, hold=True).n(100), integrate(1/(x + i), x, 0, 1, hold=True).n(100))",
    // (the last two: no node of the 100-bit rule meets the peak, and only the integrand's own terms tell of the second)
    "for h, a in ((x^3, -1), (abs(x - 1/3), 0), (1/x^2, -1), (1 + exp(-(10^6*(x - 3/10))^2), 0), (exp(-x) + 10^-6/cosh(10^6*(x - 313/1000)), 0)): print(T(lambda: integrate(h, x, a, 1, hold=True).n(100)).split(' bits: ')[-1].split('. ')[0])",
    "print((t + pi).n(100)); print((pi == 3).n(70)); print((t*sqrt(2)).n(digits=20))",
    "for f in (lambda: S.n(), lambda: S.n(100), lambda: (1 + S).n(100), lambda: (t + S).n()): print(T(f))",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" }).trim().split("\n");
  // (Sage 10.10 gives J.n(100) as 1.247056058244003, and RealField(100)(J) as 1.2470560582440028962736278118)
  refused.forEach((s, i) => assert.match(out[i], /^NotImplementedError cannot evaluate integrate\(x\*erf\(x\), x, 0, 2\) at \d+ bits: .+\. Its \.n\(\) gives the value in double precision, and numerical_integral /, s));
  assert.deepEqual(out.slice(refused.length), [
    "1.247056058244003 1.247056058244003 1.247056058244003 1.247056058244003 1.2470561 0.00000000000000000000000000000",
    "1.2470560582440029248838921341 1.24705605824400292488389213407 1.2470560582440029248838921341 1.2470560582440029248838921341 + 1.0000000000000000000000000000*I " +
      "-0.0029439417559970751161078659265 t + 1.2470560582440029248838921341 -1.2470560582440029248838921341",
    "10.000000000000000000000000000 1.7724538509055160272981674833 0.34657359027997265470861606073 - 0.78539816339744830961566084582*I",
    "the value is 0 or too close to it for a number of correct digits", ...Array(2).fill("halving the step does not bring the digits: a kink, a pole or a fast oscillation inside"),
    "the value in double precision is another one", "the integrand has a very narrow peak or a pole at about 0.313",
    "t + 3.1415926535897932384626433833", "3.1415926535897932385 == 3.0000000000000000000", "1.4142135623730950488*t",
    ...Array(4).fill("TypeError cannot evaluate symbolic expression numerically"),
  ]);
});

test("the digits of an unevaluated integral: what lies between or beyond the nodes, what cancels around it (review of #26787)", () => {
  const cases = [
    // a tail 10^80 wide (the integral is 2), one that diverges, poles inside
    ["II(exp(-x) + 10^80/(10^80 + x)^2, 0, oo).n(100)", "the integrand has a part far out, beyond the nodes, or the integral diverges"],
    ["II(exp(-x) + 1/10^100, 0, oo).n(100)", "the integrand has a part far out, beyond the nodes, or the integral diverges"],
    ["II(exp(-x)/(x - 150)^2, 0, 200).n(100)", "the integrand has a very narrow peak or a pole at about 150.0"],
    ["II(exp(-x)/(x^2 - 150^2), 0, 200).n(100)", "the integrand has a very narrow peak or a pole at about 150.0"],
    // cancellation outside of the integral; its small imaginary part; a double beside it
    ["(II(x^2, 0, 1) - 1/3 + 1/10^40).n(100)", "1.0000000000000000000000000000e-40"],
    ["(II(x^2, 0, 1) + 1.0).n(100)", "1.3333333333333333333333333333"],
    ["II(1 + I*x/10^20, 0, 1).n(100)", "1.0000000000000000000000000000 + 5.0000000000000000000000000000e-21*I"],
    ["log(II(-1 - I*x/10^80, 0, 1)).n(100)", "1.2500000000000000000000000000e-161 - 3.1415926535897932384626433833*I"],
    ["II(exp(I*x), -1, 1).n(100)", "1.6829419696157930133050046433"],
    // a width that the ends lose as doubles (mpmath: 7.45624141665737908637695751156...e-13)
    ["II(sin(sin(x)), 1, 1 + 1/10^12).n(100)", "7.4562414166573790863769575116e-13"],
  ];
  const src = ["II = lambda h, a, b: integrate(h, x, a, b, hold=True)", "def T(f):", "    try: print(f())",
    "    except NotImplementedError as e: print(str(e).split(' bits: ')[-1].split('. ')[0])", ...cases.map(([s]) => `T(lambda: ${s})`)].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(out, cases.map(([, want]) => want));
});

test("n() of integrals and sums: 15 digits are a double, equal ends give 0, bound names are not free ones (review of #26765)", () => {
  const src = [
    "t, k, y = var('t k y'); f = sin(sin(x)); J = integrate(f, x, 0, 2); S = sum(1/(k^2 + sqrt(k) + y), k, 1, oo)",
    "def T(f):",
    "    try: return f()",
    "    except TypeError as e: return e",
    "print(J.n(digits=15), (1 + J).n(digits=15), N(1 + J, digits=15), (1 + J).n(digits=15).hex(), vector([J, 1]).n(digits=15), (t + J).n(digits=15))",
    "print(*[integrate(g, x, a, b).n(100) for g, a, b in ((f, 2, 2.0), (f, t, t), (f, 2, RealField(100)(2)), (sin(sin(t*x)), 2, 2))], integrate(f, x, t, t).n())",
    "for h in (sum(S/y^2, y, 1, oo), sum(1/(k^2 + sqrt(k) + J), k, 1, oo)): print(T(lambda: h.n()), '|', T(lambda: h.n(100)))",
    "R = J.operator()(*J.operands()); print(R.n(), bool(R == J), integrate(sin(sin(t*x)), x, 0, 2).n().subs(t=1).n())",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" }).trim().split("\n");
  const zero = "0.00000000000000000000000000000", no = "cannot evaluate symbolic expression numerically";
  assert.deepEqual(out, [
    "1.247056058244003 2.247056058244003 2.247056058244003 0x1.1f9f886d37e4ap+1 (1.247056058244003, 1.00000000000000) t + 1.24705605824400",
    [zero, zero, zero, zero, "0.000000000000000"].join(" "), `${no} | ${no}`, `${no} | ${no}`,
    "1.247056058244003 True 1.247056058244003",
  ]);
});

test("sys.exit(3) in a .sage file exits with status 3 (Sage 10.10 prints 3 and exits with 1)", () => {
  const dir = mkdtempSync(join(tmpdir(), "sage-exit-"));
  try {
    const file = join(dir, "exit.sage");
    for (const [src, status] of [["import sys; sys.exit(3)", 3], ["raise SystemExit(99)", 99], ["import sys; sys.exit(int(3))", 3]] as const) {
      writeFileSync(file, src + "\n");
      for (const args of [[file], ["--sage", "-c", src]]) {
        const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
        assert.deepEqual([r.status, r.stdout, r.stderr], [status, "", ""]);
      }
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("strings are read as Python reads them: t-strings, a word that ends in f, a field two format specs deep, a carriage return", () => {
  // [source, Sage 10.10's preparse(source), Sagebrush's] (Sage's integers are left to the runtime here)
  for (const [src, sage, sagebrush] of [
    [`t"{d["1.5"]}"`, `t"{d["1.gen(5)"]}"`, `t"{d["1.5"]}"`],
    [`t"{1.5r} 2.5"`, `t"{1.5r} 2.5"`, `t"{1.5} 2.5"`],
    [`0r if"{1.5}"else 1r`, `0 if"{RealNumber('1.5')}"else 1`, `0 if"{1.5}"else 1`],
    [`f"{x:{x:{1.5r}}}"`, `f"{x:{x:{1.5r}}}"`, `f"{x:{x:{1.5}}}"`],
    [`f"{x:{1.5}{{1.5}}}"`, `f"{x:{RealNumber('1.5')}{{RealNumber('1.5')}}}"`, `f"{x:{RealNumber('1.5')}{{1.5}}}"`],
    ["f(t)=t\rprint(f(2))", `__tmp__=var("t"); f = symbolic_expression(t\rprint(f(Integer(2)))).function(t)`, `__tmp__=var("t"); f = symbolic_expression(t).function(t)\rprint(f(2))`],
  ]) {
    assert.equal(preparse(src), sagebrush);
    assert.notEqual(preparse(src), sage);
  }
});

test("a t-string's fields are plain Python, as in Sage 10.10", () => {
  const src = "x = t'{1.5} {2^3}'; print([(i.expression, i.value) for i in x.interpolations], type(x.interpolations[0].value) is float)\nprint(t'{1.5r}')".split("\n");
  // (its division and powers too; but n is one of Sage's Integers, so n/2 is Sage's)
  const more = "n = 1\nprint([i.value for i in t'{1/10+2/10==3/10} {1/2} {2**-1} {~1} {n/2} {(lambda: 1/4)()}'.interpolations], 1/2, 2^-1)\n";
  assert.equal(execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", more], { encoding: "utf8" }), "[False, 0.5, 0.5, -2, 1/2, 0.25] 1/2 1/2\n");
  assert.equal(execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src[0]], { encoding: "utf8" }), "[('1.5', 1.5), ('2^3', 1)] True\n");
  assert.throws(() => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src[1]], { encoding: "utf8", stdio: "pipe" }), /SyntaxError: invalid decimal literal/);
});

test("comments and named escapes inside f-string fields (Sage 10.10: SyntaxError)", () => {
  const src = ["print(f'''{1 # := comment\n + 2r}''')", "print(f'{f\"\\N{CJK UNIFIED IDEOGRAPH-4E00}\"}')", 'print(f"""{1r # don\'t } ! : {\r} {2r} {3r}""")'].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(out, "3\n\u4e00\n1 2 3\n");
});

test("characteristic 2, codes, and predicates Sage 10.10 doesn't decide", () => {
  const src = [
    "import warnings; warnings.simplefilter('ignore')",
    "from fractions import Fraction",
    "print(arctanh(RR(2)))",
    "print(GF(65536, 'a')(['2', '1']))",
    "print(GF(131072, 'a')(['-3', '0']))",
    "u = var('u', domain='real'); print(log(1 + sqrt(u^6)).is_real())",
    "print(is_prime(Fraction(7r, 2r)))",
    "F.<a> = GF(9)",
    "G, H = [codes.BCHCode(F, 8, d, primitive_root=a) for d in (2, 3)]",
    "print(G == H)",
    "K = GF(4, 'a')",
    "print(codes.LinearRankMetricCode(matrix(K, [[1, 0]])).vector_form_of_matrix(matrix(K, 1, 0)).base_ring())",
    "print((RR(-2)^RR(0.5)).imag().sign_mantissa_exponent())",
    "print(GF(9, 'b', modulus=x^2 + 1).multiplicative_generator())",
    // (the reasons: different dimensions, an element of order 8, and the nearest 53-bit sqrt(2))
    "print(G.dimension(), H.dimension())",
    "print(GF(9, 'b', modulus=x^2 + 1).multiplicative_generator().multiplicative_order())",
    "m = 6369051672525773; print((2*m - 1)^2 < 2*4^53 < (2*m + 1)^2)",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" }).trim().split("\n");
  const sage = ["NaN", "a^2", "TypeError", "False", "TypeError", "True", "Integer Ring", "(1, 6369051672525772, -52)", "2*b + 2"];
  const sagebrush = ["0.549306144334055 + 1.57079632679490*I", "a", "1", "True", "False", "False", "Finite Field in a of size 2^2", "(1, 6369051672525773, -52)", "b + 1"];
  assert.deepEqual(out, [...sagebrush, "7 6", "8", "True"]);
  assert.ok(sagebrush.every((l, i) => l !== sage[i]));
});

test("partial fractions over ZZ add up to the fraction (Sage 10.10's don't beside a square of 2*z - 3)", () => {
  const src = [
    "Z.<z> = ZZ[]; R.<x> = QQ[]; A.<u> = AA[]",
    "for f in (z^3/((z - 1)*(2*z - 3)^2), z^4/((z - 1)*(2*z - 3)^2)):",
    "    q, p = f.partial_fraction_decomposition(); print(q, q + sum(p) == f)",
    "print(R(2).content(), inverse_mod(u, 3), power_mod(u, -1, 3), (x - 2).resultant(AA['x'](0)))",
    "try: inverse_mod(x, [1, 0, 1])",
    "except TypeError: print('TypeError')",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  // (Sage 10.10: 1 and z + 3 with the same fractions; an AttributeError, two times a NotImplementedError and a ValueError; 0)
  assert.equal(out, "0 True\n0 True\n1 0 0 0\nTypeError\n");
});

test("a complex number with a NaN part is neither below nor above another (Sage 10.10: both)", () => {
  const src = [
    "n = CC(RR('NaN'))",
    "def show(f):",
    "    try: print(f())",
    "    except Exception as e: print(type(e).__name__)",
    "show(lambda: (n < 0, 0 < n))",
    "show(lambda: (n > 0, n <= n))",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" }).trim().split("\n");
  // Sage 10.10's answers: (True, True), (False, True)
  assert.deepEqual(out, ["(False, False)", "(False, False)"]);
});

test("a symbolic range whose length needs simplifying is counted (Sage 10.10: TypeError); one that depends on a variable is refused", () => {
  const src = [
    "print(len(srange(x*(x + 1), 4*x^2 + 4*x, x^2 + x)))",
    "try: srange(0, x)",
    "except TypeError as e: print(e)",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(out, ["3", "unable to simplify to float approximation"]);
});

test("ranges: no number before the end is lost, and list and iterator agree (Sage 10.10: other lists)", () => {
  const rows: [string, string][] = [
    ["srange(0, 1.00001)", "[0.000000000000000, 1.00000000000000]"],
    ["srange(0, 1.1, endpoint_tolerance=0.1)", "[0.000000000000000, 1.00000000000000]"],
    ["list(ellipsis_iter(1, Ellipsis, 5, 9))", "[1, 2, 3, 4, 5, 9]"],
    ["list(ellipsis_iter(1, 2, 3))", "[1, 2, 3]"],
    ["list(ellipsis_iter(2, Ellipsis, 2, Ellipsis, 4))", "[2, 3, 4]"],
    ["ellipsis_range(1, 2, oo)", "[1, 2, +Infinity]"],
    ["ellipsis_range(1.0, Ellipsis, 3, 'x')", "[1.00000000000000, 2.00000000000000, 3.00000000000000, 'x']"],
    ["ellipsis_range(QQbar(1/2), Ellipsis, 3)", "[1/2, 3/2, 5/2]"],
    ["ellipsis_range(1, Ellipsis, None)", "TypeError"],
  ];
  const src = ["def show(f):", "    try: print(f())", "    except Exception as e: print(type(e).__name__)", ...rows.map(([c]) => `show(lambda: ${c})`)].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(out, rows.map((r) => r[1])); // Sage 10.10's answers: design/sage-deviations.md
});

test("radicals and logarithms by the principal branch under assumptions (Sage 10.10: by the one for x > 0)", () => {
  const rows: [string, string, string, string][] = [
    ["x < 0", "log(x^2)", "2*log(x)", "2*log(-x)"],
    ["x < 0", "sqrt(x^2 - 2*x + 1)", "x - 1", "-x + 1"],
    ["x < 0", "(x^2)^(1/4)", "sqrt(x)", "sqrt(-x)"],
    ["x < 0", "sqrt(-x^2)", "I*x", "-I*x"],
    ["x < 1", "sqrt(4 - 4*x)", "2*I*sqrt(x - 1)", "2*sqrt(-x + 1)"],
  ];
  const src = [
    "def value(e): return CC(e.subs(x=-1))",
    ...rows.map(([a, e]) => `assume(${a}); f = ${e}; g = f.canonicalize_radical(); forget(); print(g, abs(value(f) - value(g)) < 1e-9)`),
    // (Sage's forms differ from the input at x = -1)
    ...rows.map(([, e, s]) => `print(abs(value(${e}) - value(${s})) > 1/2)`),
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(out, [...rows.map((r) => `${r[3]} True`), ...rows.map(() => "True")]);
});

test("arctanh and arccosh off the real domain, where Sage 10.10 gives NaN or drops a component", () => {
  // [input, Sage 10.10's answer, Sagebrush's]
  const rows = [
    ["arctanh(pi).n()", "NaN", "0.329765314956699 + 1.57079632679490*I"],
    ["arccosh(-pi).n()", "NaN", "-1.81152627246085 + 3.14159265358979*I"],
    ["arccosh(sqrt(2)/2).n()", "NaN", "0.785398163397448*I"],
    ["arccosh(RR(-2))", "NaN", "1.31695789692482 + 3.14159265358979*I"],
    ["arctanh(SR(1e200))", "-1.57079632679490*I", "1.00000000000000e-200 - 1.57079632679490*I"],
    ["arctanh(ComplexField(100)(2^-300, 3)).real()", "1.4693679385278593849609206715e-39", "4.9090934652977265530957719550e-92"],
    ["arctanh(SR(ComplexField(100)(2^40)))", "9.0949470177292823791503906250e-13 - 1.5707963267948966192313216916*I", "9.0949470177292823791503931327e-13 - 1.5707963267948966192313216916*I"],
  ];
  const src = [
    ...rows.map(r => `print(${r[0]})`),
    // (the reasons: the inverse of each, and x/(1 + y^2))
    "print(all(abs(t) < 1e-14 for t in (CC(arctanh(pi)).tanh() - CC(pi), CC(arccosh(-pi)).cosh() + CC(pi), CC(arccosh(sqrt(2)/2)).cosh() - CC(sqrt(2)/2))))",
    "print(RealField(100)(2^-300/10))",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(out, [...rows.map(r => r[2]), "True", rows[5][2]]);
  assert.ok(rows.every(r => r[1] !== r[2]));
});

test("function('sin') is not sin (Sage 10.10 hands it to Maxima by name)", () => {
  const src = "sine = sin; f = function('sin'); sin = sine\nprint(bool(f(x) == sin(x)), integrate(f(x), x), f(pi/2).simplify_full(), f(0), sin(0), bool(function('H', nargs=1)(x) == function('H')(x)))";
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(out, "False integrate(sin(x), x) sin(1/2*pi) sin(0) 0 False\n"); // Sage 10.10: True -cos(x) 1 sin(0) 0 True
});

test("infinities in symbolic expressions: directions, and SignError is a RuntimeError", () => {
  const src = [
    "print(I*SR(oo), SR(oo)*(pi - 3), SR(oo)*cos(2))",
    "for f in (lambda: SR(oo) - SR(oo), lambda: 0*SR(oo), lambda: x*oo, lambda: I*SR(oo) + oo):",
    "    try: f()",
    "    except RuntimeError as e: print(type(e).__name__, e)",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  // (Sage 10.10: ((pi - 3)/abs(pi - 3))*Infinity, (cos(2)/abs(cos(2)))*Infinity, and RuntimeError in each)
  assert.deepEqual(out.trim().split("\n"), [
    "(I)*Infinity +Infinity -Infinity",
    "SignError cannot add infinity to minus infinity",
    "SignError cannot multiply infinity by zero",
    "RuntimeError indeterminate expression: infinity * f(x) encountered.",
    "RuntimeError indeterminate expression: infinity - infinity encountered.",
  ]);
});

test("algebraic numbers: I as an exponent, exact quotients of polynomials, and an order beside pi + I as Sage's", () => {
  const src = [
    "print(AA(2)^I, QQbar(2)^I)", // Sage 10.10: TypeErrors, though AA(2)^SR(I) is 2^I there
    "print((RR['t'].gen()/AA(1/49))[1] == 49, (RealField(5)['t'].gen()/AA(1/11))[1])", // False 10.
    "print(bool(QQbar(2).sqrt() < pi + I), bool(pi + I > QQbar(2).sqrt()))", // False False, as here
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(out, "2^I 2^I\nTrue 11.\nFalse False\n");
});

test("real and imaginary parts of constants, written out or as good doubles", () => {
  const src = [
    "print(arctan(1+I).real_part())",
    "print(arcsin(1/3).real_part())",
    "print(sqrt(1-sqrt(2)).real_part())",
    "print(zeta(3).real_part())",
    "print(gamma(1+I).real_part())",
    "print(float((10^16*arctanh(1/10^16)).real_part()))",
    "print(float(log(1+1/10^20).real_part()))",
    "print(float(sin(pi+1/10^20).real_part()))",
    "print(arcsin(1/3).is_real())",
    "print(arccosh(2).is_real())",
    "print(bool(cos(1/10^50) < 1))",
    // (not deviations: outside the domain, and equality near a double stays what it was)
    "print(arcsin(2).is_real(), bool(cos(1/10^50) > 1), bool(1.5*pi == 1.5*pi), bool(sqrt(2) == float(sqrt(2))))",
    // (comparing with the double beside it expanded the power: 49 seconds)
    "import time; t = time.time(); p = (pi - 2)^1000; print(bool(p > float(p)*0.999999r), bool(p == float(p)), time.time() - t < 20)",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" }).trim().split("\n");
  const sage = ["real_part(arctan(I + 1))", "real_part(arcsin(1/3))", "sqrt(abs(-sqrt(2) + 1))*cos(1/2*arctan2(0, -sqrt(2) + 1))", "zeta(3)", "real_part(gamma(I + 1))", "1.1102230246251563", "0.0", "1.2246467991473532e-16", "False", "False", "False"]; // Sage 10.10's lines
  const sagebrush = ["1/2*pi - 1/2*arctan(2)", "arcsin(1/3)", "0", "1.20205690315959", "0.498015668118356", "1.0", "1e-20", "-1e-20", "True", "True", "True"];
  assert.deepEqual(out, [...sagebrush, "False False True False", "True False True"]);
  assert.ok(sagebrush.every((l, i) => l !== sage[i]));
});

test("ideals of polynomials over a ring of polynomials: membership and equality", () => {
  const src = [
    "A.<s> = QQ[]; B.<x,y> = A[]",
    "print(x in B.ideal(x, y), s*x*y in B.ideal(s*x), x in B.ideal(s*x))",
    "print(B.ideal(x) == B.ideal(2*x), B.ideal(x) == B.ideal(s*x), 1 in B.ideal(s*x, s*x + s))",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(out, "True True False\nTrue False False\n");
});

test("a formatted string's field with = shows the typed text (Sage 10.10 shows its rewritten one)", () => {
  const src = 'A.<a,b> = ZZ[]\nprint(f"{A.0 in A=} {A.1=}")\nprint(f"{1_000.5=}")';
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(out, "A.0 in A=True A.1=b\n1_000.5=1000.50000000000\n");
});

test("a carriage return ends a line: an error shows the line it is on", () => {
  const bad = (sage: boolean, src: string) => {
    try { execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...(sage ? ["--sage"] : []), "-c", src], { encoding: "utf8", stdio: "pipe" }); return ""; } catch (e: any) { return String(e.stderr); }
  };
  for (const sage of [true, false]) for (const end of ["\r", "\r\n", "\n"]) {
    assert.match(bad(sage, `x=1.5${end}return 2.5\nprint(3)`), /line 2\n +return 2\.5\n/);
    assert.match(bad(sage, `x=1.5${end}\nif x: x.y\nprint(3)`), /AttributeError/);
  }
});

test("forms of R.<x> = v, of ranges and of numbers, in a cell and in a file", () => {
  const src = [
    "c = False; R.<x> = 5 if c else QQ[]; print(R, x^2)",
    "a = [1, 4]; print([*a, 6..8], [1..(k := 3)], k, list((1..3)))",
    "f(t) = t^2,; print(f(3))",
    "print(R.00, 5r.0, type(5r.1).__name__)",
  ].join("\n") + "\n";
  const want = "Univariate Polynomial Ring in x over Rational Field x^2\n[1, 4, 6, 8] [1, 2, 3] 3 [1, 2, 3]\n9\nx 5.0 float\n";
  const dir = mkdtempSync(join(tmpdir(), "sage-forms-"));
  try {
    const file = join(dir, "a.sage"), cli = __dirname + "/../src/cli.js";
    // (a file's numbers are made at its top, so the names of V.<a,b> go nowhere: the space has its own)
    writeFileSync(file, src + "V.<a,b> = QQ^2; print(a, b)\nS.<y>, n = GF(5)['y'], 3; print(y, n)\n");
    assert.equal(execFileSync(process.execPath, [cli, "--sage", "-c", src], { encoding: "utf8" }), want);
    assert.equal(execFileSync(process.execPath, [cli, file], { encoding: "utf8" }), want + "(1, 0) (0, 1)\ny 3\n");
  } finally {
    rmSync(dir, { recursive: true });
  }
});
