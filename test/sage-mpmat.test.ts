import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Matrices over RealField(p) (lib/_sage_realmat.py): what
// sage-tests/test_realfield_matrix can't show against Sage's output, since
// Sage computes by its own elimination: that the determinant is the exact one
// rounded once, that a system without a solution is refused, and that a
// solution follows the field's directed rounding.

const CLI = __dirname + "/../src/cli.js";
// (each child's wall-clock bound, scaled by SAGEBRUSH_TIME_SCALE as in test/ffmat-heap.test.ts)
const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);
const sage = (src: string) => {
  const r = spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim().split("\n");
};

test("the determinant is that of the stored entries, rounded once, where cancellation costs bits", () => {
  // (Hilbert matrices, as rounded into the field)
  const out = sage(`
for p in [53, 64, 100, 200]:
    R = RealField(p)
    for n in [3, 4, 12]:
        H = matrix(R, n, n, lambda i, j: 1 / (i + j + 1))
        print(p, n, H.det() == R(matrix(QQ, [[x.exact_rational() for x in r] for r in H.rows()]).det()))
`);
  assert.deepEqual(out, [53, 64, 100, 200].flatMap((p) => [3, 4, 12].map((n) => `${p} ${n} True`)));
});

test("a system without a solution is refused, one that only its rounding makes unsolvable is solved", () => {
  const out = sage(`
def t(A, b, **kw):
    try: return A.solve_right(b, **kw)
    except ValueError as e: return "ValueError: %s" % e
for K in [RR, RealField(100), ComplexField(70)]:
    A = matrix(K, 3, 2, [1/10, 3/10, 2/10, 6/10, 1, 1])
    b = A * vector(K, [1/3, 1/7])
    x = t(A, b)
    print(max(abs(x[0] - 1/3), abs(x[1] - 1/7)) < 1e-14, t(A, b + vector(K, [0, 0, 1/1000])) != "", t(A, b + vector(K, [0, 1/1000, 0])))
    print(t(matrix(K, 3, 1, [1, 1, 1]), vector(K, [1, 1, 1 + 1e-6])), t(matrix(K, 3, 1, [1, 1, 1]), vector(K, [1, 1, 2]), check=False)[0] == 1)
`);
  const no = "ValueError: matrix equation has no solutions";
  assert.deepEqual(out, Array(3).fill(["True True " + no, no + " True"]).flat());
});

test("an inconsistent, numerically singular system raises, where Sage returns an unchecked vector (a deliberate deviation)", () => {
  // (sage-tests/test_realfield_matrix.deviations.md: Sage 10.9's solve_right
  // turns its check off over an inexact ring and returns (1, 0) here; the
  // consistent system's solution is Sage's, in sage-tests/test_realfield_matrix)
  const out = sage(`
for p in [64, 333]:
    R = RealField(p)
    S = matrix(R, [[1, 2], [2, 4]])
    for b in [vector(R, [1, 3]), matrix(R, [[1, 0], [3, 0]])]:
        try:
            print(p, S.solve_right(b))
        except ValueError as e:
            print(p, "ValueError:", e)
`);
  assert.deepEqual(out, [64, 64, 333, 333].map((p) => `${p} ValueError: matrix equation has no solutions`));
});

test("solve_right rounds in the field's direction (RealField(p, rnd=...)), not to nearest", () => {
  // (3 x = +-1: the quotient in the field's rounding; printed as the
  // sign of x - exact: RNDU above, RNDD below, RNDZ toward zero)
  const out = sage(`
for p in [64, 100, 333]:
    row = []
    for rnd in ["RNDU", "RNDD", "RNDZ"]:
        R = RealField(p, rnd=rnd)
        T = matrix(R, [[3]])
        for b in [1, -1]:
            x = T.solve_right(vector(R, [b]))[0].exact_rational()
            row.append(sign(x - b / 3))
    print(p, row)
`);
  for (const line of out) assert.match(line, /^\d+ \[1, 1, -1, -1, -1, 1\]$/, line);
  assert.equal(out.length, 3);
});
