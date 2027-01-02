import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function run(...lines: string[]) {
  const input = lines.join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("HyperellipticCurve over odd finite fields checks the branch polynomial", () => {
  const out = run(
    "R<x> := PolynomialRing(GF(5)); Type(HyperellipticCurve(x^5-x+1));",
    "HyperellipticCurve(x^5+1);",
    "HyperellipticCurve(x^6+x+1);",
    "T<t> := PolynomialRing(GF(2)); HyperellipticCurve(t^5+t+1);",
  ).replace(/\s+/g, " ");
  // x^5+1 = (x+1)^5 over GF(5). The first polynomial instead has derivative -1.
  assert.match(out, /^CrvHyp /);
  assert.match(out, /repeated root/);
  assert.match(out, /odd degree at least three/);
  assert.match(out, /Characteristic two is unsupported/);
  assert.doesNotMatch(out, /Traceback/);
});

test("Genus counts the branch at infinity for odd-degree double covers", () => {
  // Four, six and eight simple branch points, including infinity.
  assert.equal(run(
    "R<x> := PolynomialRing(GF(5)); Genus(HyperellipticCurve(x^3-x));",
    "Genus(HyperellipticCurve(x^5-x+1));",
    "Genus(HyperellipticCurve(2*x^7+1));",
  ), "1\n2\n3\n");
});

test("Points of odd-degree hyperelliptic curves include the unique point at infinity", () => {
  // For a in GF(q), a^q-a vanishes. The three fibers below have two,
  // one and zero affine points respectively, independently of root order.
  assert.equal(run(
    "R<x> := PolynomialRing(GF(5)); C := HyperellipticCurve(x^5-x+1); Genus(C); #Points(C);",
    "S := Points(C); Type(S); Type(S[1]);",
    "#[P : P in S | P[3] eq 0];",
    "#[P : P in S | P[3] eq 1 and P[2]^2 eq P[1]^5-P[1]+1];",
    "#RationalPoints(HyperellipticCurve(x^5-x));",
    "#Points(HyperellipticCurve(x^5-x+2));",
    "T<t> := PolynomialRing(GF(9)); #Points(HyperellipticCurve(t^9-t+1));",
  ), "2\n11\nSetIndx\nPtHyp\n1\n10\n6\n1\n19\n");
});

test("Sage odd hyperelliptic models compare and hash by field and polynomial", () => {
  const src = [
    "R.<x> = GF(5)[]",
    "A = HyperellipticCurve(x^5-x+1)",
    "B = HyperellipticCurve(1-x+x^5)",
    "C = HyperellipticCurve(x^5-x+2)",
    "S.<x> = GF(7)[]",
    "D = HyperellipticCurve(x^5-x+1)",
    "print(A == B, A != C, A != D, len({A,B,C,D}))",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "True True True 3\n");
});
