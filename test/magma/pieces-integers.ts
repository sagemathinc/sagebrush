import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

// Original inputs. The first two fractions are 3 + 1/(2 + 1/3) and
// 1/(2 + 1/3). The two columns have determinant -1.
const rows = [
  ["ContinuedFraction(24/7);", "[ 3, 2, 3 ]"],
  ["Convergents(ContinuedFraction(3/7));", "[3 1] [7 2]"],
  ["FactorizationToInteger(Factorization(-175));", "175"],
  ["Facint(Factorization(81));", "81"],
  ["IsPower(125); IsPower(26); IsPower(15,4);", "true 5 3 false false"],
  ["r := 42; b,r := IsPower(22,3); b; assigned r;", "false false"],
  ["Iroot(80,3); Iroot(81,4); Iroot(7,2^60);", "4 3 1"],
  ["IsIntegral(13); IsIntegral(2/9);", "true false"],
  ["IsSquarefree(35); IsSquarefree(45);", "true false"],
  ["s,t := Squarefree(392); s; t; s*t^2;", "2 14 392"],
  ["PrimeBasis(-275);", "[ 5, 11 ]"],
  ["ExactQuotient(-54,9); ExactQuotient(5/8,3);", "-6 5/24"],
  ["BestApproximation(15/21,8);", "5/7"],
  ["Conjugate(-15/21);", "-5/7"],
  ["AbsoluteValue(-15/21);", "5/7"],
  ["ShiftLeft(-3,70) eq -3*2^70;", "true"],
  ["ShiftRight(-17,3); ShiftRight(23,2^60);", "-3 0"],
  ["BitwiseAnd(-3,15);", "13"],
  ["BitwiseOr(2^70,3) eq 2^70+3;", "true"],
  ["BitwiseXor(-1,2^70) eq -1-2^70;", "true"],
  ["Ilog2(2^90-1); Ilog2(2^90);", "89 90"],
  ["Ilog(7,7^22-1); Ilog(7,7^22);", "21 22"],
  ["IsCoprime(-28,15); IsCoprime(14,21);", "true false"],
];

const errors = [
  ["Conjugate(GF(11)!3);", "not supported yet"],
  ["AbsoluteValue(RealField()!3);", "not supported yet"],
  ["PrimeBasis([10,21]);", "not supported yet"],
  ["IsPower(GF(5)!2,3);", "not supported yet"],
  ["IsSquarefree(PolynomialRing(Integers())!3);", "not supported yet"],
  ["ContinuedFraction(RealField()!3);", "not supported yet"],
  ["ExactQuotient(2,3/5);", "not supported yet"],
  ["IsIntegral(GF(7)!3);", "not supported yet"],
  ["Radical(98);", "Bad argument types"],
  ["Radical(-77);", "Bad argument types"],
  ["ExactQuotient(14,4);", "Runtime error"],
  ["IsPower(-6);", "must be at least two"],
  ["Iroot(17,-3);", "must be at least two"],
  ["Ilog(-5,11);", "must be at least two"],
  // (no record settles these)
  ["ExactQuotient(6,0);", "not supported yet"],
  ["ExactQuotient(-14,4);", "not supported yet"],
  ["IsPower(1);", "not supported yet"],
  ["IsPower(-6,3);", "not supported yet"],
  ["Iroot(17,1);", "not supported yet"],
  ["Ilog(1,11);", "not supported yet"],
  ["Iroot(8/2,3);", "Bad argument types"],
  ["IsIntegral(Matrix(1,1,[3/2]));", "Bad argument types"],
  ["BitwiseAnd(GF(7)!2,1);", "not supported yet"],
  ["IsSquarefree(1/2);", "Bad argument types"],
  ["Facint([5,2]);", "not supported yet"],
  ["Convergents([3,1/2]);", "not supported yet"],
  ["ShiftLeft(1,-2);", "not supported yet"],
  ["IsPower(729);", "not supported yet"],
  ["IsPower(49,2);", "not supported yet"],
  ["Squarefree(-49);", "not supported yet"],
  ["ContinuedFraction(-4/9);", "not supported yet"],
  ["BestApproximation(3/11,4);", "not supported yet"],
  ["PrimeBasis(-1);", "not supported yet"],
  ["IsIntegral(15/5);", "not supported yet"],
];

function check(data: string[][], error: boolean) {
  const input = data.map(([code]) => code + '\n"--";\n').join("") + '"done";\n';
  const run = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(run.status, 0, run.stderr);
  const parts = run.stdout.split(/^--\n/m);
  assert.equal(parts.pop()?.trim(), "done", run.stdout);
  assert.equal(parts.length, data.length, run.stdout);
  const failures: string[] = [];
  data.forEach(([code, expected], i) => {
    const actual = parts[i].replace(/\s+/g, " ").trim();
    const ok = error ? actual.includes("Runtime error in '" + code.split("(")[0] + "'") && actual.includes(expected) : actual === expected;
    if (!ok) failures.push(code + " got " + actual + ", wanted " + expected);
  });
  assert.deepEqual(failures, []);
}

test("integer intrinsics give exact values, including at power boundaries", () => check(rows, false));
test("integer intrinsics reject wrong types and invalid arguments", () => check(errors, true));

test("integer overloads distinguish an unsupported call from a type error in catch", () => {
  const input = `try x := PrimeBasis([10,21]); catch e print "caught gap"; end try;
try x := Radical(98); catch e print "caught type"; end try;
try x := ExactQuotient(14,4); catch e print "caught value"; end try;
try x := IsPower(-6); catch e print "caught value"; end try;
try x := Iroot(17,-3); catch e print "caught value"; end try;
try x := Ilog(-5,11); catch e print "caught value"; end try;
try x := ExactQuotient(6,0); catch e print "caught gap"; end try;
try x := IsPower(1); catch e print "caught gap"; end try;
try x := Iroot(17,1); catch e print "caught gap"; end try;
try x := Ilog(1,11); catch e print "caught gap"; end try;
`;
  const run = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /not supported yet/);
  assert.doesNotMatch(run.stdout, /^caught gap$/m);
  assert.equal(run.stdout.match(/^caught value$/gm)?.length, 4, run.stdout);
  assert.match(run.stdout, /^caught type$/m);
});
