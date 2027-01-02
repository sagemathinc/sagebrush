import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// is_minimal() is Sage's: true only for the reduced global minimal model (a1, a3 in {0, 1}, a2 in {-1, 0, 1}), so a
// minimal model that isn't reduced is not minimal (#18286; is_minimal became self == self.minimal_model() in #17482).
// The expected lines are Sage 10.10's output for the same program.

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) => spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

test("is_minimal is true only for the reduced minimal model, as Sage's (#18286)", () => {
  const r = run("E = EllipticCurve([-5,9,4,-6,-10])\nprint(E.is_minimal())\nprint(E.minimal_model())\nprint(E.minimal_model().is_minimal())\nprint(EllipticCurve([1,2,3,4,5]).is_minimal())\nprint(EllipticCurve([0,0,0,16,64]).is_minimal())\nprint(EllipticCurve('11a1').is_minimal())\nprint(EllipticCurve([0,-1,1,-10,-20]).is_minimal())\nprint(EllipticCurve([1,1,1,1,1]).minimal_model())\n");
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, "False\nElliptic Curve defined by y^2 + x*y + y = x^3 - 94*x + 330 over Rational Field\nTrue\nFalse\nFalse\nTrue\nTrue\nElliptic Curve defined by y^2 + x*y + y = x^3 + x^2 + x + 1 over Rational Field\n");
});

test("global minimality only factors common divisors of c4 and c6", () => {
  const r = run(`import _sage_ec_local as local
seen = []
factor_int = local._factor_int
def record(n):
    seen.append(abs(n))
    return factor_int(n)
local._factor_int = record
print(EllipticCurve([7,11])._is_minimal())
print(all((48*7) % n == 0 and (864*11) % n == 0 for n in seen))
print([EllipticCurve([7*u**4,11*u**6])._is_minimal() for u in [2,3,5,101]])
print(EllipticCurve([0,1])._is_minimal(), EllipticCurve([-16,0])._is_minimal())
`);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "True\nTrue\n[False, False, False, False]\nTrue False\n");
});
