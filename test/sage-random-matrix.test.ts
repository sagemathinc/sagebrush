// Sage mode: random_matrix() carries out each option it takes or refuses it in words.  It gave a matrix of rank 3 for
// algorithm='echelonizable', rank=2, took any word for algorithm=, had y among the entries for x=0, y=2 and ignored density=
// over finite fields.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = join(__dirname, "..", "src", "cli.js");

function sage(src: string): string[] {
  const dir = mkdtempSync(join(tmpdir(), "sage-random-matrix-"));
  try {
    const f = join(dir, "t.sage");
    writeFileSync(f, "def T(f):\n    try:\n        print(f())\n    except Exception as e:\n        print(type(e).__name__ + ':', e)\n" + src);
    const r = spawnSync(process.execPath, [cli, "--sage", f], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout.trimEnd().split("\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const RINGS: [string, string][] = [["ZZ", "Integer Ring"], ["QQ", "Rational Field"], ["GF(7)", "Finite Field of size 7"], ["Zmod(12)", "Ring of integers modulo 12"], ["RDF", "Real Double Field"]];

test("random_matrix: an algorithm that isn't available is refused by its name, and an unknown one is a ValueError", () => {
  const asked = ["'echelonizable', rank=2", "'echelon_form', num_pivots=2", "'subspaces', rank=2", "'diagonalizable', eigenvalues=(1, 2), dimensions=(3, 1)", "'unitary'", "'bistochastic'"];
  const lines = RINGS.flatMap(([K]) => [...asked, "'nonsense'"].map((a) => `T(lambda: random_matrix(${K}, 4, 4, algorithm=${a}))`));
  const names = "randomize, echelon_form, echelonizable, subspaces, unimodular, diagonalizable, unitary, bistochastic";
  assert.deepEqual(sage(lines.join("\n") + "\nT(lambda: random_matrix(GF(7), 4, 4, algorithm='unimodular'))\nT(lambda: random_matrix(QQ, 3, algorithm='echelonizable', rank=2))\nT(lambda: matrix.random(GF(7), 3, 4, algorithm='echelonizable', rank=2))\n"), [
    ...RINGS.flatMap(([, name]) => [
      ...asked.map((a) => `NotImplementedError: random_matrix(..., algorithm=${a.split(",")[0]}) over ${name} is not available in sagebrush yet`),
      `ValueError: random_matrix() has no algorithm 'nonsense'; its names are ${names}`,
    ]),
    "NotImplementedError: random_matrix(..., algorithm='unimodular') over Finite Field of size 7 is not available in sagebrush yet",
    "NotImplementedError: random_matrix(..., algorithm='echelonizable') over Rational Field is not available in sagebrush yet",
    "NotImplementedError: random_matrix(..., algorithm='echelonizable') over Finite Field of size 7 is not available in sagebrush yet",
  ]);
});

test("random_matrix: an option that nothing reads is refused by its name", () => {
  const no = (k: string, ring: string, rest = "") => `NotImplementedError: random_matrix(..., ${k}=...) over ${ring}${rest} is not available in sagebrush yet`;
  const uni = " with algorithm='unimodular'";
  assert.deepEqual(sage(`
T(lambda: random_matrix(ZZ, 3, 3, num_bound=50))
T(lambda: random_matrix(ZZ, 3, 3, den_bound=50))
T(lambda: random_matrix(QQ, 3, 3, x=0, y=5, num_bound=3))
T(lambda: random_matrix(QQ, 3, 3, rank=2))
T(lambda: random_matrix(ZZ, 3, 3, distribution='uniform'))
T(lambda: random_matrix(GF(7), 3, 3, x=0, y=2))
T(lambda: random_matrix(GF(7), 3, 3, rank=2))
T(lambda: random_matrix(ZZ, 3, 3, algorithm='unimodular', upper_bound=3))
T(lambda: random_matrix(ZZ, 3, 3, algorithm='unimodular', density=0.5))
T(lambda: random_matrix(ZZ, 3, 2, algorithm='unimodular'))
T(lambda: random_matrix(ZZ, 3, 3, nonsense=3))
T(lambda: random_matrix(GF(7), 3, 3, nonsense=3))
T(lambda: MatrixSpace(ZZ, 3).random_element(nonsense=3))
T(lambda: MatrixSpace(GF(7), 3).random_element(nonsense=3))
T(lambda: random_matrix(ZZ, 3, 3, rank=None).dimensions())
T(lambda: [random_matrix(K, 4, 4, algorithm='unimodular').det() for K in (ZZ, QQ)])
T(lambda: "sparse=True gives a dense matrix with the same entries" in " ".join(random_matrix.__doc__.split()))
`), [
    no("num_bound", "Integer Ring"), no("den_bound", "Integer Ring"), no("num_bound", "Rational Field"), no("rank", "Rational Field"),
    no("distribution", "Integer Ring"), no("x", "Finite Field of size 7"), no("rank", "Finite Field of size 7"),
    no("upper_bound", "Integer Ring", uni), no("density", "Integer Ring", uni),
    "ValueError: a unimodular matrix is square, not 3 x 2",
    ...Array(4).fill("TypeError: random_matrix() got an unexpected keyword argument 'nonsense'"),
    "(3, 3)", "[1, 1]", "True",
  ]);
});

// (Sage 10.9 has x to y - 1 too, but for y <= x it ignores both bounds, and y alone bounds nothing: design/sage-deviations/matrix-normal-forms.md)
test("random_matrix: over ZZ the entries are from x to y - 1, dense, sparse and by the matrix space alike", () => {
  // (900 entries: that one of at most 10 values never comes has a chance below 10^-40)
  assert.deepEqual(sage(`
V = lambda A: sorted(set(A.list()))
for make in [lambda **o: random_matrix(ZZ, 30, 30, **o), lambda **o: random_matrix(ZZ, 30, 30, sparse=True, **o), lambda **o: MatrixSpace(ZZ, 30).random_element(**o),
             lambda **o: MatrixSpace(ZZ, 30, sparse=True).random_element(**o), lambda **o: random_matrix(QQ, 30, 30, **o)]:
    T(lambda: [V(make(x=0, y=2)), V(make(x=5)), V(make(x=-3, y=-1)), V(make(x=-2, y=3)), V(make(x=7, y=8)), V(make(x=1))])
    T(lambda: make(x=3, y=3))
    T(lambda: make(x=3, y=1))
    T(lambda: make(x=0))
    T(lambda: make(y=3))
`), Array(5).fill([
    "[[0, 1], [0, 1, 2, 3, 4], [-3, -2], [-2, -1, 0, 1, 2], [7], [0]]",
    "TypeError: x must be < y", "TypeError: x must be < y", "TypeError: x must be > 0",
    "TypeError: random_matrix(..., y=...) needs x too: the entries are from x to y - 1",
  ]).flat());
});

test("random_matrix: density= leaves the other entries 0 over every ring, and nothing else changes the draw", () => {
  // (900 entries, each drawn with probability 0.1: 90 expected, a deviation of 9; 180 is ten deviations off)
  assert.deepEqual(sage(`
for K in [ZZ, QQ, GF(2), GF(7), GF(101), GF(9, 'a'), Zmod(12), RDF, RR]:
    count = lambda A: sum(1 for x in A.list() if x != 0)
    some = [count(random_matrix(K, 30, 30, density=0.1)), count(MatrixSpace(K, 30).random_element(density=0.1))]
    print(all(0 < c < 180 for c in some), count(random_matrix(K, 30, 30, density=0)), random_matrix(K, 2, 3, density=0.5).parent() == MatrixSpace(K, 2, 3))
for K in [GF(7), GF(9, 'a'), RDF]:
    set_random_seed(5); a = random_matrix(K, 3, 4).list()
    set_random_seed(5); print(a == [K.random_element() for _ in range(12)])
A = random_matrix(RDF, 20, 20, min=3, max=4)
print(all(3 <= x <= 4 for x in A.list()))
`), [...Array(9).fill("True 0 True"), "True", "True", "True", "True"]);
});
