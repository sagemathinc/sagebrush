// What Sage mode makes of the arguments of some functions: an exponent or a weight that isn't an integer, bounds of
// random entries, colours outside [0, 1], and indices and dimensions on Euclidean spaces.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

/** Each row's expression in one session of Sage mode: its value's text, or the kind of its error. */
function answers(setup: string, rows: [string, string][]) {
  const dir = mkdtempSync(join(tmpdir(), "sage-arguments-"));
  try {
    const f = join(dir, "rows.sage");
    writeFileSync(f, `${setup}\nfor s in ${JSON.stringify(rows.map((r) => r[0]))}:\n    try: print(sage_eval(s, globals()))\n    except Exception as e: print(type(e).__name__)\n`);
    const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", f], { encoding: "utf8", timeout: 120000 });
    assert.equal(r.stderr, "");
    return r.stdout.trimEnd().split("\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const check = (setup: string, rows: [string, string][]) => {
  const got = answers(setup, rows);
  assert.deepEqual(rows.map(([s], i) => `${s} -> ${got[i]}`), rows.map(([s, w]) => `${s} -> ${w}`));
  assert.equal(got.length, rows.length);
};

test("coefficient(x, n): n is a number of any ring", () => check("x, y = var('x y')", [
  // (by hand: 3*x^2 + 1 has 3 at x^2, and (x + 1)^3 has 3; no term with x^2.5)
  ["(3*x^2 + 1).coefficient(x, 2.0)", "3"],
  ["(3*x^2 + 1).coefficient(x, RDF(2))", "3"],
  ["((x + 1)^3).coefficient(x, 2.0)", "3"],
  ["(1/x + x).coefficient(x, -1.0)", "1"],
  ["(3*x^(1/2)).coefficient(x, 0.5)", "3"],
  ["(3*x^2.5 + 1).coefficient(x, 2.5)", "3"],
  ["(sqrt(2)*x^2 + y).coefficient(x, 0.0)", "y"],
  ["(3*x^2 + 1).coefficient(x, 2.5)", "0"],
  ["(2*x^y).coefficient(x, 2.0)", "0"],
]));

test("sturm_bound(k) is ceil(k m/12) for every real weight k, m the index of the group", () => check("G = Gamma0(29)", [
  // (by hand: Gamma0(N) has the index 1, 3, 6, 12, 72 for N = 1, 2, 4, 11, 36, and 30 for 29; Sage 10.10 has the same)
  ["[Gamma0(N).sturm_bound(9/2) for N in [1, 2, 4, 11, 36]]", "[1, 2, 3, 5, 27]"],
  ["[Gamma0(N).sturm_bound(1/2) for N in [1, 2, 4, 11, 36]]", "[1, 1, 1, 1, 3]"],
  ["[Gamma0(N).sturm_bound(4) for N in [1, 2, 4, 11, 36]]", "[1, 1, 2, 4, 24]"],
  ["[G.sturm_bound(k) for k in [RR(3.2), RDF(0.4), AA(3).sqrt(), RIF(4), 4.1, -3, -1/2, 0]]", "[8, 1, 5, 10, 11, -7, -1, 0]"],
  ["parent(G.sturm_bound(9/2))", "Integer Ring"],
  ["G.sturm_bound('4.5')", "TypeError"],
  ["G.sturm_bound(I)", "TypeError"],
]));

test("random_vector's bounds go to the ring; hue takes each of its three numbers modulo 1", () => check("set_random_seed(0)", [
  ["sorted(set(random_vector(ZZ, 200, x=2, y=5)))", "[2, 3, 4]"],
  ["sorted(set(random_vector(ZZ, 200, 2, 5)))", "[2, 3, 4]"],
  ["sorted(set(random_vector(200, x=3)))", "[0, 1, 2]"],
  ["random_vector(ZZ, 0, 3)", "()"],
  ["all(2 <= a <= 3 for a in random_vector(RDF, 50, 2, 3))", "True"],
  ["{a.denominator() for a in random_vector(QQ, 50, num_bound=9, den_bound=1)}", "{1}"],
  ["max(random_vector(QQ, 200, num_bound=9, den_bound=1)) > 2", "True"],
  ["random_vector(ZZ, 3, y=4)", "TypeError"],
  // (by hand: 2 and 3 are 0 modulo 1, so white, or black for the value; 1 stays 1)
  ["hue(0, 2), hue(0, 3, 1), hue(0, 1, 2)", "((1.0, 1.0, 1.0), (1.0, 1.0, 1.0), (0.0, 0.0, 0.0))"],
  ["hue(0, 1.5), hue(0, -0.5), hue(0, 1, -0.25)", "((1.0, 0.5, 0.5), (1.0, 0.5, 0.5), (0.75, 0.0, 0.0))"],
  ["hue(0), hue(1), hue(1.25, 0.5, 0.75)", "((1.0, 0.0, 0.0), (1.0, 0.0, 0.0), (0.5625, 0.75, 0.375))"],
]));

const SPACES = `from sage.manifolds.operators import curl
E.<X,Y> = EuclideanSpace(); E3 = EuclideanSpace(3); E4 = EuclideanSpace(4); E0.<a,b> = EuclideanSpace(start_index=0)
pol.<r,ph> = E.polar_coordinates()
v = E.vector_field(X, Y); w = E3.vector_field(1, 2, 3); w4 = E4.vector_field(1, 2, 3, 4); g = E.metric()`;
test("Euclidean spaces: dimensions, coordinates and indices are checked", () => check(SPACES, [
  ["v.dot(w)", "ValueError"], ["v + w", "ValueError"], ["w.cross(v)", "ValueError"], ["g(v, w)", "ValueError"],
  ["v.dot(v).expr()", "X^2 + Y^2"],
  ["w4.cross(w4)", "ValueError"],
  ["curl(v)", "ValueError"], ["curl(w4)", "NotImplementedError"], ["curl(w).display()", "0"],
  // (dx^2 + dy^2 = dr^2 + r^2 dph^2)
  ["g[1, 1], g[1, 2], g[pol.frame(), 2, 2, pol]", "(1, 0, r^2)"],
  ["g[:].list()", "[1, 0, 0, 1]"],
  ["g[0, 1]", "IndexError"], ["g[1, 3]", "IndexError"], ["g[1]", "ValueError"], ["g[1, :]", "NotImplementedError"],
  ["v[1], v[2], v[:]", "(X, Y, [X, Y])"],
  ["v[0]", "IndexError"], ["v[3]", "IndexError"], ["v[-1]", "IndexError"], ["v[[0]]", "IndexError"], ["list(v)", "TypeError"],
  ["E0.vector_field(a, b)[0]", "a"], ["E0.vector_field(a, b)[2]", "IndexError"],
  ["EuclideanSpace(2.5)", "TypeError"], ["EuclideanSpace(6/2)", "Euclidean space E^3"],
  ["E((1, 2, 3))", "ValueError"], ["E((1,))", "ValueError"], ["E((1, 2)).coord()", "(1, 2)"],
]));
