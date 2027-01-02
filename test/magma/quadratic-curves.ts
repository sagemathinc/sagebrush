import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function session(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: input + "\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

const setup = "K<i> := QuadraticField(-1); E := EllipticCurve([K!(-1),K!0]); P := E![i,1-i];";

test("quadratic curve arithmetic doubles a Gaussian point to rational two-torsion", () => {
  // The tangent slope is -1-i. Its line through (i,1-i) also contains
  // (0,0), which is its own inverse and differs from the identity.
  assert.equal(session(setup + " 2*P; 4*P;"), "(0 : 0 : 1)\n(0 : 1 : 0)\n");
});

test("quadratic curve points retain their field, group law and projective coordinates", () => {
  const out = session([
    setup,
    "assert Parent(P) eq E(K); assert Parent(P[1]) eq K; assert P eq E![2*i,2-2*i,2];",
    "assert P+P eq E![0,0]; assert P-P eq E!0; assert -P eq P*3; assert IsZero(P*4);",
    "assert Eltseq(P) eq [i,1-i,K!1]; assert [P,2*P][2] eq E![0,0];",
    // On y² + y = x³ - x the tangent at the origin is y = -x,
    // with third intersection (1,-1), whose inverse is (1,0).
    "L<a> := QuadraticField(2); C := EllipticCurve([L|0,0,1,-1,0]); Q := C![0,0];",
    "assert 2*Q eq C![1,0]; assert -Q eq C![0,-1];",
    // Genuinely non-rational coefficients. (0,i) is on y²=x³+i*x-1.
    "D := EllipticCurve([i,-1]); R := D![0,i]; assert R[2] eq i; assert IsZero(R+(-R));",
    'print "ok";',
  ].join("\n"));
  assert.equal(out, "ok\n");
});

test("quadratic point constructors reject singular equations and invalid or incompatible points", () => {
  const out = session([
    setup,
    "EllipticCurve([K|0,0]);",
    "E![i,i];",
    "E![0,0,0];",
    "D := EllipticCurve([i,-1]); P + D![0,i];",
    "Order(P);",
    "IsZero(4*P);",
  ].join("\n"));
  const flat = out.replace(/\s+/g, " ");
  assert.match(flat, /singular curve/);
  assert.equal(flat.match(/give coordinates on this curve/g)?.length, 2);
  assert.match(flat, /'\+': \+ for points of two elliptic curves over a quadratic field is not supported yet/);
  assert.match(flat, /Use IsZero\(n\*P\)/);
  assert.match(out, /true\n$/);
});
