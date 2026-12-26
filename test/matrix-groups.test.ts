import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "../..");
const cli = (...args: string[]) =>
  execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), ...args], { encoding: "utf8", maxBuffer: 1 << 26 });
const rows = (program: string) => cli("--sage", "-c", program).trim().split("\n");

for (const name of ["test_matrix_groups"]) {
  test(`${name}: every line as Sage 10.10`, () => {
    const file = join(root, "sage-tests", name);
    assert.equal(cli("--sage", file + ".sage"), readFileSync(file + ".out", "utf8"));
  });
}

// Recorded in sage-tests/test_matrix_groups.deviations.md: Sage 10.10 answers these
// differently.
test("matrix groups: membership does not depend on the storage of a matrix", () => {
  assert.deepEqual(rows(`
D = diagonal_matrix(GF(11),[1,2]); H = MatrixGroup(D, matrix(GF(11),[[0,1],[1,0]]))
print(D in H, matrix(GF(11),[[1,0],[0,2]]) in H, matrix(GF(11),[[1,0],[0,2]],sparse=True) in H)
M = matrix(GF(3),[[1,1],[0,1]],sparse=True)
print(M in SL(2,3), M in MatrixGroup(M), diagonal_matrix(GF(3),[1,2,2,1]) in Sp(4,3))
print(diagonal_matrix(GF(3),[1,2]) in SL(2,3), diagonal_matrix(GF(3),[1,2,1,2]) in Sp(4,3))
`), ["True True True", "True True True", "False False"]);
});

test("matrix groups against the definitions: closure, element orders, centers", () => {
  assert.deepEqual(rows(`
from collections import Counter
def orders(G):
    return dict(sorted(Counter(int(g.order()) for g in G).items()))
for G in (SL(2,3), SL(2,5), GL(2,3), SL(3,2), Sp(4,2)):
    print(G.order(), orders(G))
for G in (SL(2,3), GL(2,4), SL(2,5), Sp(2,5), GL(1,9), MatrixGroup(GL(2,3).gens())):
    L = list(G); S = set(L)
    assert len(L) == len(S) == G.order() and all(~g in S for g in L) and all(g*h in S for g in L for h in G.gens())
    assert set(x.matrix() for x in G.center()) == set(x.matrix() for x in L if all(x*y == y*x for y in G.gens()))
# Schreier-Sims on the generators alone, against the order formulas.
print(all(MatrixGroup(X(n,q).gens()).order() == X(n,q).order()
          for X in (GL, SL, Sp) for n, q in ((2,2),(2,9),(2,13),(4,2),(4,3),(6,2))))
print(all(MatrixGroup(X(3,q).gens()).order() == X(3,q).order() for X in (GL, SL) for q in (2,3,4,5,7)))
`), [
    "24 {1: 1, 2: 1, 3: 8, 4: 6, 6: 8}",
    "120 {1: 1, 2: 1, 3: 20, 4: 30, 5: 24, 6: 20, 10: 24}",
    "48 {1: 1, 2: 13, 3: 8, 4: 6, 6: 8, 8: 12}",
    "168 {1: 1, 2: 21, 3: 56, 4: 42, 7: 48}",
    "720 {1: 1, 2: 75, 3: 80, 4: 180, 5: 144, 6: 240}",
    "True", "True",
  ]);
});

test("matrix groups too large to list are refused before memory runs out", () => {
  assert.deepEqual(rows(`
for f in (lambda: next(iter(SL(2,10007))), lambda: SL(2,1009).list()):
    try:
        f()
    except MemoryError as e:
        print(type(e).__name__)
print(SL(2,10007).order(), GL(30,7).random_element() in GL(30,7), SL(2,10007).center().order())
`), [
    ...Array(2).fill("SagebrushMemoryError"),
    "1002101460336 True 2",
  ]);
});

test("classical groups made in a long loop are released, and recent ones stay identical", () => {
  assert.deepEqual(rows(`
G = SL(2,3)
for n in range(1, 3000):
    for q in (2, 3, 5):
        y = SL(n,q)
print(y is SL(2999,5), G == SL(2,3), G.gen(0)*SL(2,3).gen(0) == G.gen(0)^2)
`), ["True True True"]);
});

test("isomorphism of abelian and matrix groups", () => {
  assert.deepEqual(rows(`
print(AbelianGroup([6]).is_isomorphic(GL(1,7)), AbelianGroup([2,4]).is_isomorphic(GL(1,9)))
print(AbelianGroup([6]).is_isomorphic(SL(2,2)), AbelianGroup([0]).is_isomorphic(GL(1,7)))
print(AbelianGroup([10^9+6]).is_isomorphic(GL(1,10^9+7)), AbelianGroup([2,5*10^8+3]).is_isomorphic(GL(1,10^9+7)))
D2 = MatrixGroup(matrix(GF(5),[[2,0],[0,1]]), matrix(GF(5),[[1,0],[0,2]]))
print([AbelianGroup(L).is_isomorphic(D2) for L in ([4,4], [2,8], [16], [2,2,4])])
print(AbelianGroup([5]).is_isomorphic(MatrixGroup(matrix(GF(5),[[1,1],[0,1]]))))
print(MatrixGroup(matrix(GF(10^9+7),[[5]])).order())
`), ["True False", "False False", "True True", "[True, False, False, False]", "True", "1000000006"]);
});
