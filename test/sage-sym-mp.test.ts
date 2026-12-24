import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Elements of RealField(p), p != 53, in symbolic expressions: each
// operation on numbers (sums, products, quotients, integer powers and
// functions, with numbers of other precisions, rationals, RR and RDF) gives
// exactly what RealNumberMP's own operation gives, the digits and the field
// (test/sym_mp_parity.sage); those past the exponents an expression holds
// are refused.  Against Sage itself: sage-tests/test_sym_realfield.sage.
const TEST = __dirname + "/../../test/";
test("RealField(p) numbers in symbolic expressions: parity with RealNumberMP", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", TEST + "sym_mp_parity.sage"], { encoding: "utf8", timeout: 300000 });
  assert.equal(out, "checked 5153 refused 77 bad 0\n");
});

// ComplexField(p) numbers likewise: each sum, product, quotient and integer
// power with numbers of other precisions, reals, rationals and Gaussian
// rationals gives exactly ComplexNumberMP's (test/sym_mpc_parity.sage), Sage's
// ComplexNumber's operations, each step rounded (against Sage itself:
// sage-tests/test_sym_complexfield.sage and test_complexfield_ops.sage).
test("ComplexField(p) numbers in symbolic expressions: parity with ComplexNumberMP", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", TEST + "sym_mpc_parity.sage"], { encoding: "utf8", timeout: 300000 });
  assert.equal(out, "checked 7473 refused 27 bad 0\n");
});

// A value Sage computes with what sagebrush doesn't have yet (the inverse
// functions off the real line, gamma at a pole), an infinity, or a value past
// the exponents an expression holds is refused, never a wrong number; a call
// of NaN stays as it is, as Sage's.  (The complex values of reals, log(-2),
// sqrt(-2), (-2)^(1/3), 2*I, and the functions at a zero, log(0) and cot(0)
// among them, are values now: sage-tests/test_sym_complexfield.sage.)
test("RealField(p) numbers in symbolic expressions: complex, infinite and undefined values refused", () => {
  const cases = [
    "arcsin(SR(R(2)))", "arccos(SR(R(-3)))", "arccosh(SR(R(0.5)))", "arctanh(SR(R(2)))", "arctanh(SR(R(1)))",
    "arccosh(SR(R('inf')))", "tanh(SR(R('inf')))", "exp(SR(R('-inf')))", "gamma(SR(R(0)))",
    "exp(SR(R(10)**40))", "exp(SR(-R(2)**70))", "gamma(SR(ComplexField(100)(1, 2)))", "arcsin(SR(ComplexField(100)(1, 2)))",
    "SR(ComplexField(100)(1, 2))**(10**6)", "exp(SR(ComplexField(100)(10**40, 1)))",
    // (a value of CC past the doubles, from a real of RealField(p): Sage's CC holds it)
    "RealField(100)(QQ(10)**400) * CC(1, 1)",
  ];
  // Sage 10.10's values: factorial at a pole, and ComplexField(p) numbers meeting a 53-bit one beyond the doubles
  // (exact parts, as eval reads a literal 1e400 as Python's float)
  const valued: [string, string][] = [
    ["factorial(SR(R(-2)))", "NaN"],
    ["ComplexField(100)(QQ(10)**400, 0) + RR(1)", "1.00000000000000e400"],
    ["ComplexField(100)(QQ(10)**400, 0) * RR(1)", "1.00000000000000e400"],
    ["ComplexField(100)(2**2000, 2**-2000) * CC(1, 1)", "1.14813069527425e602 + 1.14813069527425e602*I"],
    ["ComplexField(100)(1, QQ(10)**-330) + RR(1)", "2.00000000000000 + 1.00000000000000e-330*I"],
    ["CC(1, 1) + ComplexField(100)(QQ(10)**400, 0)", "1.00000000000000e400 + 1.00000000000000*I"],
    ["RDF(3) * ComplexField(100)(QQ(10)**-320, 1)", "3.00000000000000e-320 + 3.00000000000000*I"],
  ];
  const src = ["R = RealField(100)", "for s in " + JSON.stringify([...cases, ...valued.map((v) => v[0])]) + ":", "    try:", "        print(s, eval(s))",
    "    except NotImplementedError as _err:", "        print(s, 'refused:', _err)", "print(arcsin(SR(R('nan'))))"].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });
  const lines = out.trim().split("\n");
  assert.equal(lines.length, cases.length + valued.length + 1, out);
  cases.forEach((c, i) => assert.ok(lines[i].startsWith(c + " refused: ") && / is not available in sagebrush yet( \(CC holds doubles\))?$/.test(lines[i]), lines[i]));
  valued.forEach(([s, v], i) => assert.equal(lines[cases.length + i], s + " " + v));
  assert.equal(lines[lines.length - 1], "arcsin(NaN)");
});

// A ComplexField(p) number meeting a 53-bit one in CC with a part past the doubles' normal range (rounded to 53 bits:
// 2^1024 and the tie that rounds to it, below the smallest normal, a subnormal, an underflow), in either part, either
// sign, either side, meets it in CC's 53-bit field with MPFR's exponents, as Sage: Sage 10.10's value also where no
// double holds it (1 + 2^-1075 rounds to 1).  The values just inside: sage-tests/test_complexfield_range.sage.
test("ComplexField(p) numbers meeting CC beyond the doubles' range: Sage's value", () => {
  const src = [
    "C = ComplexField(100)",
    "MAXD = (2 - QQ(2)^-52) * 2^1023",
    "vals = [MAXD + QQ(2)^970, QQ(2)^1024, QQ(2)^-1022 - QQ(2)^-1076 - QQ(2)^-1110, QQ(2)^-1074, QQ(2)^-1075, QQ(2)^-1100]",
    "for v in vals:",
    "    for sgn in [1, -1]:",
    "        for z in [C(sgn * v, 1), C(1, sgn * v)]:",
    "            for f in [lambda: z + RR(1), lambda: RDF(1) + z, lambda: z * RDF(2), lambda: RR(1) - z]:",
    "                try:",
    "                    print(f())",
    "                except NotImplementedError as _err:",
    "                    print('R' if 'the double range' in str(_err) and 'not available in sagebrush yet' in str(_err) else 'BAD ' + str(_err))",
    "print(ComplexField(100)(QQ(10)**-320, 1) + RR(1))",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });
  // Sage 10.10's values, in order: per v (as listed), per sign, C(sgn*v, 1) then C(1, sgn*v), the four operations
  const want = [
    ["1.79769313486232e308 + 1.00000000000000*I", "1.79769313486232e308 + 1.00000000000000*I", "3.59538626972463e308 + 2.00000000000000*I", "-1.79769313486232e308 - 1.00000000000000*I"],
    ["2.00000000000000 + 1.79769313486232e308*I", "2.00000000000000 + 1.79769313486232e308*I", "2.00000000000000 + 3.59538626972463e308*I", "-1.79769313486232e308*I"],
    ["-1.79769313486232e308 + 1.00000000000000*I", "-1.79769313486232e308 + 1.00000000000000*I", "-3.59538626972463e308 + 2.00000000000000*I", "1.79769313486232e308 - 1.00000000000000*I"],
    ["2.00000000000000 - 1.79769313486232e308*I", "2.00000000000000 - 1.79769313486232e308*I", "2.00000000000000 - 3.59538626972463e308*I", "1.79769313486232e308*I"],
    ["1.79769313486232e308 + 1.00000000000000*I", "1.79769313486232e308 + 1.00000000000000*I", "3.59538626972463e308 + 2.00000000000000*I", "-1.79769313486232e308 - 1.00000000000000*I"],
    ["2.00000000000000 + 1.79769313486232e308*I", "2.00000000000000 + 1.79769313486232e308*I", "2.00000000000000 + 3.59538626972463e308*I", "-1.79769313486232e308*I"],
    ["-1.79769313486232e308 + 1.00000000000000*I", "-1.79769313486232e308 + 1.00000000000000*I", "-3.59538626972463e308 + 2.00000000000000*I", "1.79769313486232e308 - 1.00000000000000*I"],
    ["2.00000000000000 - 1.79769313486232e308*I", "2.00000000000000 - 1.79769313486232e308*I", "2.00000000000000 - 3.59538626972463e308*I", "1.79769313486232e308*I"],
    ["1.00000000000000 + 1.00000000000000*I", "1.00000000000000 + 1.00000000000000*I", "4.45014771701440e-308 + 2.00000000000000*I", "1.00000000000000 - 1.00000000000000*I"],
    ["2.00000000000000 + 2.22507385850720e-308*I", "2.00000000000000 + 2.22507385850720e-308*I", "2.00000000000000 + 4.45014771701440e-308*I", "-2.22507385850720e-308*I"],
    ["1.00000000000000 + 1.00000000000000*I", "1.00000000000000 + 1.00000000000000*I", "-4.45014771701440e-308 + 2.00000000000000*I", "1.00000000000000 - 1.00000000000000*I"],
    ["2.00000000000000 - 2.22507385850720e-308*I", "2.00000000000000 - 2.22507385850720e-308*I", "2.00000000000000 - 4.45014771701440e-308*I", "2.22507385850720e-308*I"],
    ["1.00000000000000 + 1.00000000000000*I", "1.00000000000000 + 1.00000000000000*I", "9.88131291682493e-324 + 2.00000000000000*I", "1.00000000000000 - 1.00000000000000*I"],
    ["2.00000000000000 + 4.94065645841247e-324*I", "2.00000000000000 + 4.94065645841247e-324*I", "2.00000000000000 + 9.88131291682493e-324*I", "-4.94065645841247e-324*I"],
    ["1.00000000000000 + 1.00000000000000*I", "1.00000000000000 + 1.00000000000000*I", "-9.88131291682493e-324 + 2.00000000000000*I", "1.00000000000000 - 1.00000000000000*I"],
    ["2.00000000000000 - 4.94065645841247e-324*I", "2.00000000000000 - 4.94065645841247e-324*I", "2.00000000000000 - 9.88131291682493e-324*I", "4.94065645841247e-324*I"],
    ["1.00000000000000 + 1.00000000000000*I", "1.00000000000000 + 1.00000000000000*I", "4.94065645841247e-324 + 2.00000000000000*I", "1.00000000000000 - 1.00000000000000*I"],
    ["2.00000000000000 + 2.47032822920623e-324*I", "2.00000000000000 + 2.47032822920623e-324*I", "2.00000000000000 + 4.94065645841247e-324*I", "-2.47032822920623e-324*I"],
    ["1.00000000000000 + 1.00000000000000*I", "1.00000000000000 + 1.00000000000000*I", "-4.94065645841247e-324 + 2.00000000000000*I", "1.00000000000000 - 1.00000000000000*I"],
    ["2.00000000000000 - 2.47032822920623e-324*I", "2.00000000000000 - 2.47032822920623e-324*I", "2.00000000000000 - 4.94065645841247e-324*I", "2.47032822920623e-324*I"],
    ["1.00000000000000 + 1.00000000000000*I", "1.00000000000000 + 1.00000000000000*I", "1.47243036580457e-331 + 2.00000000000000*I", "1.00000000000000 - 1.00000000000000*I"],
    ["2.00000000000000 + 7.36215182902286e-332*I", "2.00000000000000 + 7.36215182902286e-332*I", "2.00000000000000 + 1.47243036580457e-331*I", "-7.36215182902286e-332*I"],
    ["1.00000000000000 + 1.00000000000000*I", "1.00000000000000 + 1.00000000000000*I", "-1.47243036580457e-331 + 2.00000000000000*I", "1.00000000000000 - 1.00000000000000*I"],
    ["2.00000000000000 - 7.36215182902286e-332*I", "2.00000000000000 - 7.36215182902286e-332*I", "2.00000000000000 - 1.47243036580457e-331*I", "7.36215182902286e-332*I"],
    ["1.00000000000000 + 1.00000000000000*I"],
  ].flat();
  assert.equal(out, want.join("\n") + "\n");
});

// CC on the left of a product with the same ComplexField(p) numbers: it meets them in CC's 53-bit field, as Sage
// (#2743), also past the doubles; within them it is -1 + I or 1 + I here.
test("CC on the left times a ComplexField(p) number at the doubles' range: Sage's value", () => {
  const src = [
    "C = ComplexField(100)",
    "MAXD = (2 - QQ(2)^-52) * 2^1023",
    "vals = [MAXD + QQ(2)^970, QQ(2)^1024, QQ(2)^-1022 - QQ(2)^-1076 - QQ(2)^-1110, QQ(2)^-1074, QQ(2)^-1075, QQ(2)^-1100]",
    "for v in vals:",
    "    for sgn in [1, -1]:",
    "        for z in [C(sgn * v, 1), C(1, sgn * v)]:",
    "            try:",
    "                print(CC(1, 1) * z)",
    "            except NotImplementedError as _err:",
    "                print('REFUSED' if str(_err).endswith('not available in sagebrush yet (CC holds doubles)') else 'BAD ' + str(_err))",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });
  // (Sage 10.10's values: the first eight are past the doubles)
  const big = ["1.79769313486232e308 + 1.79769313486232e308*I", "-1.79769313486232e308 + 1.79769313486232e308*I", "-1.79769313486232e308 - 1.79769313486232e308*I", "1.79769313486232e308 - 1.79769313486232e308*I"];
  const m1 = "-1.00000000000000 + 1.00000000000000*I", p1 = "1.00000000000000 + 1.00000000000000*I";
  assert.equal(out, [...big, ...big, ...Array(8).fill([m1, p1]).flat()].join("\n") + "\n");
});

// The canonical order is total with NaN, -0 and +0 among the numbers (a sort of
// terms with NaN was inconsistent: a panic in the engine, or an order that
// depended on how the terms came in), for RealField(p) and RR alike.
test("RealField(p) and RR numbers: one canonical order with NaN and signed zeros", () => {
  const src = [
    "import random",
    "x = var('x')",
    "for F in (RealField(100), RR):",
    "    outs = set()",
    "    for seed in range(12):",
    "        random.seed(int(seed))",
    "        vals = [F('nan'), F(0), F(-0.0), F('inf'), F('-inf')] + [F(k)/7 for k in range(-12, 13) if k]",
    "        random.shuffle(vals)",
    "        outs.add(str(sum(x^SR(v) for v in vals) + sum(x^k for k in range(-5, 6))))",
    "    print(len(outs))",
  ].join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });
  assert.equal(out, "1\n1\n");
});
