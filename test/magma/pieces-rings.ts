import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function run(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}

test("residue rings, symbols and orders agree with direct enumeration", () => {
  const src: string[] = [], want: string[] = [];
  function check(expr: string, value: number | boolean | string) {
    src.push(expr + ";");
    want.push(String(value));
  }
  for (let n = 2; n <= 15; n++) {
    const R = "Integers(" + n + ")";
    let exponent = 1;
    const orders: number[] = [];
    for (let a = 0; a < n; a++) {
      let x = 1, order = 0;
      for (let k = 1; k <= n; k++) {
        x = x * a % n;
        if (x === 1) { order = k; break; }
      }
      orders.push(order);
      check("Modorder(" + (a - n) + "," + n + ")", order);
      if (a) check("IsZeroDivisor(" + R + "!" + a + ")", order === 0);
    }
    const units = orders.filter(Boolean);
    while (!units.every(k => exponent % k === 0)) exponent++;
    const generator = orders.includes(units.length);
    check("CarmichaelLambda(" + n + ")", exponent);
    if (!generator || n <= 4 || orders[2] === units.length) {
      check("PrimitiveRoot(" + n + ")", generator ? orders.indexOf(units.length) : 0);
    }
    for (const name of ["IsDomain", "IsPID", "IsUFD", "IsEuclideanDomain", "IsField"]) {
      check(name + "(" + R + ")", units.length === n - 1);
    }
    check("IsCommutative(" + R + ")", true);
    check("IsFinite(" + R + ")", "true " + n);
    check("Modulus(" + R + ")", n);
  }
  function symbol(a: number, p: number) {
    if (a % p === 0) return 0;
    for (let i = 1; i < p; i++) if ((i*i - a) % p === 0) return 1;
    return -1;
  }
  for (let a = -6; a <= 6; a++) {
    check("LegendreSymbol(" + a + ",11)", symbol(a, 11));
    check("JacobiSymbol(" + a + ",33)", symbol(a, 3) * symbol(a, 11));
    const two = a % 2 === 0 ? 0 : (a*a - 1) % 16 === 0 ? 1 : -1;
    check("KroneckerSymbol(" + a + ",22)", two * symbol(a, 11));
    check("ModByPowerOf2(" + a + ",4)", (a + 16) % 16);
    check("Modsqrt(" + a + ",2)", (a + 6) % 2);
  }
  check("IsCoercible(Integers(), -36/6)", "true -6");
  check("IsCoercible(Integers(), 5/8)", false);
  check("RationalReconstruction(Integers(101)!41)", "true 3/5");
  check("RationalReconstruction(Integers(101)!10)", false);
  check('Category("xy") eq Type("xy")', true);
  check("Category(<2,3>) eq Tup", true);
  check("Category(8/2) eq FldRatElt", true);
  assert.deepEqual(run(src.join("\n") + "\n").trim().split("\n"), want);
});

test("ring operations distinguish integer arguments, rings and elements", () => {
  const bad = ["Modorder(1,1)", "Modsqrt(3,5)", "IsCoercible(5,1)",
    "IsField(11)", "RationalReconstruction(12)", "PrimitiveRoot(1)", "LegendreSymbol(5,21)",
    "JacobiSymbol(7,12)", "KroneckerSymbol(8/2,9)", "CarmichaelLambda(7/2)",
    "Modulus(Integers(9)!2)", "IsCommutative(1)",
    "IsEuclideanDomain(4)", "IsZeroDivisor(2)", "IsDomain(3)", "IsPID(3)", "IsFinite(7)",
    "IsUFD(4)", "ModByPowerOf2(3,-1)"];
  const out = run(bad.join(";\n") + ";\n");
  for (const expr of bad) assert.ok(out.includes("Runtime error in '" + expr.split("(")[0] + "'"), out);
});

test("unsupported ring operations pass through a catch without running it", () => {
  const pending = [
    "Modsqrt(4,15)", "IsCoercible(Integers(),[1])", "IsCoercible(Rationals(),2)",
    "IsCoercible(Integers(),true)", 'IsCoercible(Integers(),"4")',
    "IsField(GF(5))", "IsFinite(Rationals())", "IsDomain(Integers())",
    "IsPID(Rationals())", "IsUFD(Rationals())", "IsEuclideanDomain(Integers())",
    "IsCommutative(Integers())", "Modulus(Integers())", "IsZeroDivisor(Integers(7)!0)",
    "Category(PolynomialRing(Integers()))", "Category(true)", "LegendreSymbol(5,2)",
    "PrimitiveRoot(0)", "Modorder(1,-7)", "CarmichaelLambda(0)", "LegendreSymbol(5,22)", "JacobiSymbol(7,1)", "JacobiSymbol(7,-15)",
    "ModByPowerOf2(11,0)", "ModByPowerOf2(11,-2)",
    "RationalReconstruction(Integers(101)!12)", "RationalReconstruction(Integers(101)!30)",
  ];
  const source = pending.map(expr => `try b := ${expr}; print "answered"; catch e print "caught"; end try;`);
  const text = run(source.join("\n") + "\n");
  assert.doesNotMatch(text, /^(answered|caught)$/m);
  assert.equal((text.match(/not\s+supported/g) || []).length, pending.length, text);
  const recorded = ["IsField(11)", "Modorder(1,1)", "PrimitiveRoot(1)", "CarmichaelLambda(1)", "Modsqrt(3,5)", "LegendreSymbol(5,21)", "JacobiSymbol(7,12)", "JacobiSymbol(7,0)"];
  assert.equal(run(recorded.map((x) => `try b := ${x}; catch e print "caught"; end try;\n`).join("")), "caught\n".repeat(recorded.length));
});
