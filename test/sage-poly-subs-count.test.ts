import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(__dirname, "..", "src", "cli.js");

function sage(script: string): string {
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-poly-count-"));
  try {
    const file = join(dir, "count.sage");
    writeFileSync(file, script);
    const r = spawnSync(process.execPath, [CLI, "--sage", file], { encoding: "utf8", timeout: 300000 });
    assert.ifError(r.error);
    assert.equal(r.status, 0, (r.stdout + r.stderr).slice(-2000));
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// A loop over the coefficients multiplies polynomials once for each of them, by ones that grow: cubic time in all.
// Counted, not timed: the products and sums of polynomials that one substitution makes, at two degrees.
test("subs of a polynomial over ZZ or QQ for another: no polynomial arithmetic for each coefficient", () => {
  const out = sage(`
import _sage_poly
calls = [0]
def counted(f):
    def g(*args):
        calls[0] += 1
        return f(*args)
    return g
z = ZZ['x'].gen(); q = QQ['x'].gen(); y = QQ['y'].gen()
s = PolynomialRing(ZZ, 'x', sparse=True).gen()
pairs = [(p, v) for p in (z, q, s) for v in (z + 1, q + 1, y + 1, s + 1)]
powers = {d: [(p + 1)^d for p, v in pairs] for d in (20, 80)}
values = {d: [(v + 1)^d for p, v in pairs] for d in (20, 80)}
for name in ("__mul__", "__rmul__", "__add__", "__radd__"):
    setattr(_sage_poly.Polynomial, name, counted(getattr(_sage_poly.Polynomial, name)))
for d in (20, 80):
    calls[0] = 0
    rs = [f.subs(x=v) for f, (p, v) in zip(powers[d], pairs)]
    rs += [f.subs({p: v}) for f, (p, v) in zip(powers[d], pairs)]
    n = calls[0]
    print(d, n, all(r == w for r, w in zip(rs, 2*values[d])))
`);
  assert.equal(out, "20 0 True\n80 0 True\n");
});

test("sums and products of polynomials over QQ and ZZ find their ring without its constructor", () => {
  const out = sage(`
import _sage_poly
z = ZZ['x'].gen(); q = QQ['x'].gen()
calls = [0]
make = _sage_poly.PolynomialRing
def counted(*args, **kwds):
    calls[0] += 1
    return make(*args, **kwds)
_sage_poly.PolynomialRing = counted
r = [q*z, z*q, q + z, z - q, q*(z + 1)]
_sage_poly.PolynomialRing = make
print(calls[0], all(f.parent() is q.parent() for f in r))
`);
  assert.equal(out, "0 True\n");
});
