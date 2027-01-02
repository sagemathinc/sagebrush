// Rational curves checked by their defining equations.
import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function magma(lines: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(30000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  return r.stdout.trimEnd().split("\n");
}

test("rational two-torsion counts the identity and the distinct rational roots", () => {
  const out = magma([
    "A := EllipticCurve([0,0,1,0,1]); B := EllipticCurve([7,0]); C := EllipticCurve([-9,0]);",
    "#TwoTorsionSubgroup(A); #TwoTorsionSubgroup(B); #TwoTorsionSubgroup(C);",
    "#TwoTorsionSubgroup(EllipticCurve([0,0,2,-9,-1]));",
  ]);
  // The four cubics, up to scaling, are x^3+5/4, x(x^2+7), and x(x^2-9) for both remaining curves.
  assert.deepEqual(out, ["1", "2", "4", "4"]);
});

test("minimality survives translation but not scaling by a nonunit", () => {
  const out = magma([
    "IsMinimalModel(EllipticCurve([-1,0]));",
    "IsMinimalModel(EllipticCurve([0,6,0,11,6]));",
    "IsMinimalModel(EllipticCurve([-81,0]));",
  ]);
  // Replace x with x+2, then separately scale the original by 3.
  assert.deepEqual(out, ["true", "true", "false"]);
});

test("curve refusals escape a catch that handles ordinary type errors", () => {
  const out = magma([
    "try x := jInvariant(Max); catch e print 19; end try;",
    "E := EllipticCurve([7,0]);",
    "try x := IsMinimalModel(E,7); catch e print 23; end try;",
    "try A,f := TwoTorsionSubgroup(E); print f; catch e print 29; end try;",
  ]);
  assert.equal(out[0], "19");
  assert.equal(out.filter(s => s.includes("not supported yet")).length, 2);
  assert.ok(!out.includes("23") && !out.includes("29"));
});
