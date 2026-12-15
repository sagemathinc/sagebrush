import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("Baker zero certificates, principal branches and normal forms", () => {
  const output = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage",
    __dirname + "/../../test/sage_logforms.sage"], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(output.trim().split("\n"), [
    "matching zeros", "additional zeros", "nonzeros", "normal forms", "fallback",
  ]);
});

test("logarithm embeddings refine ambiguous disks and certify the real sign", () => {
  // Sage 10.10: sqrt(2) equals the positive root alone. Subtracting
  // its upper decimal bound makes the principal argument +pi.
  const output = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", `
import math
import _sage_logforms as forms
import _sage_qqbar as qb
r = AA(2).sqrt()
class Uncertain:
    def _ball(self, digits):
        if digits == 40:
            return (-1, 0, 3)  # contains both roots, closer to the wrong one
        return r._ball(digits)
for b in (r, -r):
    print(forms._embedding(Uncertain(), [-2, 0, 1], b))

D = 10^60
a = r - QQ(math.isqrt(2*D^2) + 1)/D
f = a._minpoly_coeffs()
roots = qb._roots
def wider(g, digits):
    disks = roots(g, digits)
    if g == f and digits == 40:
        # Keep the enclosure valid but put its centre across zero.
        return [(-x, y, e+2*abs(x)) if abs(x)<1 else (x,y,e) for x,y,e in disks]
    return disks
qb._roots = wider
print(forms._side(a))
`], { encoding: "utf8" });
  assert.equal(output, "True\nFalse\n1\n");
});
