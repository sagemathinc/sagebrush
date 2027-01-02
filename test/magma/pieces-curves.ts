import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function session(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], {
    input: input + "\n", encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trimEnd();
}

test("global signs and certified orders of vanishing agree with parity", () => {
  const out = session(`A := EllipticCurve([0,-1,1,-10,-20]); B := EllipticCurve([0,0,1,-1,0]);
RootNumber(A), AnalyticRank(A);
RootNumber(B), AnalyticRank(B);
RootNumber(EllipticCurve([0,0,8,-16,0]));`);
  assert.equal(out, "1 0\n-1 1\n-1");
});

test("rational CM invariants include 0 and 1728 and exclude nonintegral j", () => {
  const out = session(`HasComplexMultiplication(EllipticCurve([0,11]));
HasComplexMultiplication(EllipticCurve([-3,0]));
HasComplexMultiplication(EllipticCurve([0,0,1,-1,0]));`);
  assert.equal(out, "true\ntrue\nfalse");
});

test("partition order and tableau counts by shape", () => {
  const out = session(`IsPartition([4,4,2]), IsPartition([2,4,2]);
[ NumberOfStandardTableaux(p) : p in Partitions(5) ];
&+[ NumberOfStandardTableaux(p)^2 : p in Partitions(7) ];`);
  assert.equal(out, "true false\n[ 1, 4, 5, 6, 5, 4, 1 ]\n5040");
});

test("unmodelled curve values and undecided input forms escape catch", () => {
  const out = session(`E := EllipticCurve([-1,0]);
try r, c := AnalyticRank(E); catch e print 901; end try;
try w := RootNumber(E,2); catch e print 902; end try;
try b := HasComplexMultiplication(42); catch e print 903; end try;
try n := NumberOfStandardTableaux([2,3]); catch e print 904; end try;
try b := IsPartition([3,0]); catch e print 905; end try;`);
  assert.doesNotMatch(out, /^90[1-5]$/m);
  assert.equal((out.replace(/\s+/g, " ").match(/not supported yet/g) || []).length, 5);
});

test("ranks above one and independent signs for conductors 389 and 5077", () => {
  const out = session(`E := EllipticCurve([0,1,1,-2,0]);
F := EllipticCurve([0,0,1,-7,6]);
RootNumber(E), AnalyticRank(E);
AnalyticRank(F), RootNumber(F);
try b := HasComplexMultiplication(EllipticCurve([GF(7)|1,3])); catch e print 913; end try;`);
  assert.match(out, /^1 2\n3 -1\n/);
  assert.doesNotMatch(out, /^913$/m);
  assert.match(out, /not\s+supported\s+yet/);
});

test("partition ranges and rectangular shapes", () => {
  const out = session(`IsPartition([1..3]), IsPartition([4..1 by -1]);
NumberOfStandardTableaux([3,3,3]);
NumberOfStandardTableaux([1,1,1,1]);`);
  assert.equal(out, "false true\n42\n1");
});
