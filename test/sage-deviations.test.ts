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

test("an injective matrix over QQ[x, y] has the zero kernel (Sage 10.10 raises ArithmeticError)", () => {
  const file = join(mkdtempSync(join(tmpdir(), "sb-dev-")), "t.sage");
  writeFileSync(file, `x, y = QQ['x,y'].gens()
print(matrix([[x, 1], [y, 1]]).right_kernel_matrix().dimensions(), matrix([[x, 1], [1, y]]).right_kernel().dimension())
try: print(matrix([[x, y]]).right_kernel_matrix())
except Exception as e: print(type(e).__name__)
`);
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--sage", file], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "(0, 2) 0\nNotImplementedError\n");
});

test("a polynomial over GF(p) times a matrix or a vector over QQ[x, y] is refused (Sage 10.10 reduces the rationals mod p)", () => {
  // [the row, Sage 10.10's answer]
  const rows: [string, string][] = [
    ["u*M", "[-2*x^2      x]"],
    ["M*u", "[-2*x^2      x]"],
    ["(1/u)*M", "[ -2 1/x]"],
    ["u*v", "(-2*x^2, x)"],
    ["v*u", "(-2*x^2, x)"],
    ["matrix([[1/2]])*w", "[3*x]"],
    ["vector([1/2])/w", "(3/x)"],
    // Sage refuses these two itself
    ["matrix([[u, 1]]) + M", "TypeError"],
    ["matrix([[u]])*M", "TypeError"],
  ];
  const file = join(mkdtempSync(join(tmpdir(), "sb-dev-")), "t.sage");
  writeFileSync(file, `u = GF(5)['x,y'].gen(0); w = GF(5)['x'].gen(); p = QQ['x,y'].gen(0); M = matrix([[p/2, 1]]); v = vector([p/2, 1])
for s in ${JSON.stringify(rows.map((r) => r[0]))}:
    try: print(eval(s))
    except Exception as e: print(type(e).__name__)
`);
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--sage", file], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trimEnd().split("\n"), rows.map(() => "TypeError"));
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
    ["SR('log2')", "log2", "log(2)"],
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
    "P = Partitions(1, min_length=2)",
    "show(lambda: P.cardinality())",
    "show(P.first)",
    "show(P.an_element)",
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
  const sage = ["(True, False, 2)", "1/t^2", "(0, 2)", "0", "[-1]", "[-2, 1]", "[3/2, 3/2]", "2*asin(1)", "False", "MIPSolverException", "UnboundLocalError", "NaN + NaN*I", "NaN + NaN*I", "NaN + NaN*I", "TypeError", "3.1415926535897932", "[0, 0, 0, 0]", "TypeError", "NotImplementedError", "0", "0.000000000000000", "NaN + NaN*I", "NaN", "[-u, 0, 0, u]", "134217728/18014398509481985", "OverflowError", "0", "e^2 + 1", "OverflowError", "OverflowError", "TypeError", "False"]; // Sage 10.10's lines
  const sagebrush = ["(True, True, 1)", "-1", "(0, 0)", "0", "StopIteration", "EmptySetError", "TypeError", "pi", "True", "1.0", "ValueError", "-infinity", "-infinity", "-infinity", "True", "3.1415926535897933", "[O(t^2), 0, 0, O(t^2)]", "0", "2", "2*x^2", "3.14159265358979e-40", "55.9551894124170", "-2.00000000000000e24", "[u, 0, 0, -u]", "1/134217728", "x^4294967296", "2", "1", "x", "0", "a + 1", "True"];
  assert.deepEqual(out.trim().split("\n"), sagebrush);
  // (every line differs from Sage's but the cardinality, which shows that the set is empty in both)
  assert.deepEqual(sagebrush.flatMap((l, i) => (l === sage[i] ? [i] : [])), [3]);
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
    "C, D = [codes.BCHCode(GF(2), 3, 2, offset=i) for i in (1, 2)]",
    "print(C == D)",
    "F.<a> = GF(9)",
    "G, H = [codes.BCHCode(F, 8, d, primitive_root=a) for d in (2, 3)]",
    "print(G == H)",
    "K = GF(4, 'a')",
    "print(codes.LinearRankMetricCode(matrix(K, [[1, 0]])).vector_form_of_matrix(matrix(K, 1, 0)).base_ring())",
    "print((RR(-2)^RR(0.5)).imag().sign_mantissa_exponent())",
    "print(GF(9, 'b', modulus=x^2 + 1).multiplicative_generator())",
    // (the reasons: the same words, different dimensions, an element of order 8, and the nearest 53-bit sqrt(2))
    "print(sorted(map(tuple, C)) == sorted(map(tuple, D)), G.dimension(), H.dimension())",
    "print(GF(9, 'b', modulus=x^2 + 1).multiplicative_generator().multiplicative_order())",
    "m = 6369051672525773; print((2*m - 1)^2 < 2*4^53 < (2*m + 1)^2)",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" }).trim().split("\n");
  const sage = ["NaN", "a^2", "TypeError", "False", "TypeError", "False", "True", "Integer Ring", "(1, 6369051672525772, -52)", "2*b + 2"];
  const sagebrush = ["0.549306144334055 + 1.57079632679490*I", "a", "1", "True", "False", "True", "False", "Finite Field in a of size 2^2", "(1, 6369051672525773, -52)", "b + 1"];
  assert.deepEqual(out, [...sagebrush, "True 7 6", "8", "True"]);
  assert.ok(sagebrush.every((l, i) => l !== sage[i]));
});
