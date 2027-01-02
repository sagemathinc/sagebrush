import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function session(input: string) {
  const run = spawnSync(process.execPath, [CLI, "--magma"], {
    input: input + "\n", encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
}

test("linear codes use the row span, including dependent generators", () => {
  // The rows are (a,b,a+b) with a,b in GF(3). Six nonzero words
  // have a zero coordinate and two have all three coordinates nonzero.
  const out = session(`C := LinearCode(Matrix(GF(3),3,3,[1,0,1,0,1,1,2,1,0]));
Length(C); Dimension(C); MinimumDistance(C); MinimumWeight(C); IsMDS(C);
WeightDistribution(C);
D := Dual(C); Dimension(D); Length(D); MinimumWeight(D);
D eq LinearCode(Matrix(GF(3),1,3,[1,1,2]));
Dual(D) eq C;
C eq LinearCode(Matrix(GF(3),2,3,[0,2,2,1,0,1]));
C eq LinearCode(Matrix(GF(3),2,3,[0,2,1,1,0,1]));`);
  assert.equal(out, "3\n2\n2\n2\ntrue\n[ <0, 1>, <2, 6>, <3, 2> ]\n1\n3\n3\ntrue\ntrue\ntrue\nfalse\n");
});

test("orthogonality checks cross terms as well as row norms", () => {
  const out = session(`C := LinearCode(Matrix(GF(2),2,4,[1,1,0,0,0,0,1,1]));
IsSelfDual(C); IsSelfOrthogonal(C); C eq Dual(C); IsMDS(C);
D := LinearCode(Matrix(GF(2),2,4,[1,1,0,0,0,1,1,0]));
IsSelfDual(D); IsSelfOrthogonal(D);
E := LinearCode(Matrix(GF(4),1,4,[1,0,1,0]));
IsSelfDual(E); IsSelfOrthogonal(E); MinimumDistance(E); WeightDistribution(E);`);
  assert.equal(out, "true\ntrue\ntrue\nfalse\nfalse\nfalse\nfalse\ntrue\n2\n[ <0, 1>, <2, 3> ]\n");
});

test("length and distance agree with Hamming and simplex parameters", () => {
  const out = session(`H := HammingCode(GF(2),3);
Length(H); MinimumDistance(H); MinimumWeight(H); IsMDS(H);
D := Dual(H); Dimension(D); MinimumDistance(D); IsSelfOrthogonal(D); Dual(D) eq H;
IsSelfDual(HammingCode(GF(3),2));
Length(HammingCode(GF(5),3));`);
  assert.equal(out, "7\n3\n3\nfalse\n3\n4\ntrue\ntrue\ntrue\n31\n");
});

test("a full space and its zero dual retain their lengths", () => {
  const out = session(`C := LinearCode(IdentityMatrix(GF(5),3));
Z := Dual(C); Length(Z); Dimension(Z); IsSelfOrthogonal(Z); IsSelfDual(Z);
WeightDistribution(Z); IsMDS(C); MinimumWeight(C);
Dual(Z) eq C;`);
  assert.equal(out, "3\n0\ntrue\nfalse\n[ <0, 1> ]\ntrue\n1\ntrue\n");
});

test("unsupported code calls pass through catch", () => {
  const out = session(`try x := Length("abc"); catch e print "caught"; end try;
try x := Length([1,2]); catch e print "caught"; end try;
try x := LinearCode(Matrix(Integers(),1,2,[1,1])); catch e print "caught"; end try;
try x := MinimumWeight(HammingCode(GF(2),1)); catch e print "caught"; end try;
try x := IsSelfOrthogonal(Dual(HammingCode(GF(5),2))); catch e print "caught"; end try;
try x := Dual(17); catch e print "caught"; end try;`);
  assert.equal(out.match(/not\s+supported\s+yet/g)?.length, 6, out);
  assert.doesNotMatch(out, /^caught$/m);
});
