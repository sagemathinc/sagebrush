import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("integer labels and ordinary permutation points share membership and hashing", () => {
  // Exercise the labelled representation directly. Plain integer domains
  // 1..n normally take the unlabelled fast path. Sage 10.10 reference:
  // A = PermutationGroup([(labels[0], labels[1])], domain=labels).
  const src = `
S = SymmetricGroup(3)
U = PermutationGroup([(1, 3)])
q = S('(1,3)')
for labels in ([1, 2, 3], [3, 1, 2], [3, 1, 4], [4, 1, 2]):
    A = PermutationGroup([(1, 2)], domain=[1, 2, 3])
    A._labels = labels
    A._positions = {x: i for i, x in enumerate(labels)}
    t = A.gen()
    print((t in S, A.is_subgroup(S), t in U, t == q, len({t, q})))
    if t == q:
        assert hash(t) == hash(q)
    if t in S:
        assert S(t) == t
`;
  const stdout = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.deepEqual(stdout.trim().split("\n"), [
    "(True, True, False, False, 2)",
    "(True, True, True, True, 1)",
    "(True, True, True, True, 1)",
    "(False, False, False, False, 2)",
  ]);
});

test("subgroup constructors support a positional _sub override", () => {
  // Model a labelled action whose constructor already attaches an ambient.
  // Sage 10.10 reference for A: Graph([(1, 2), (2, 3)]).automorphism_group().
  const src = `
class Action(PermutationGroup):
    def _sub(self, gens):
        H = super()._sub(gens)
        H._ambient = self
        return H

A = Action([(1, 3)])
B = SymmetricGroup(3).subgroup([SymmetricGroup(3)('(1,3)')])
print(A == B, B == A, A.commutator().order(), A.is_perfect())
print(A.commutator() == PermutationGroup([]))
`;
  const stdout = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(stdout, "True False 1 False\nTrue\n");
});

test("products of equal groups on different points, orbits after a stabilizer, and what an element applies to", () => {
  // Every line: Sage 10.9's.
  const src = `
def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

A = PermutationGroup([(0,1,2)], domain=range(3)); B = PermutationGroup([(1,2,3)])
a, b = A.gen(), B.gen()
show(lambda: (A == B, a * B.identity(), b * A.identity()))
show(lambda: a * b)
show(lambda: b * a)
E = PermutationGroup([(0,1,2),(0,1)], domain=range(3)); S = SymmetricGroup(3)
show(lambda: (E == S, E((0,1)) * S((1,2))))
show(lambda: S((1,2)) * E((0,1)))
show(lambda: PermutationGroup([(0,1)], domain=range(4)).gen() * b)
show(lambda: (a(0), a(7), a('abcd'), a([5,6,7]), a((5,6,7))))
show(lambda: a(None))
G = PermutationGroup([(0,1),(1,2,3)], domain=range(4))
show(lambda: (G.stabilizer(1).order(), G.orbit(0), G.orbits()))
S = SymmetricGroup(range(4))
show(lambda: (S.stabilizer(1).order(), S.orbit(0), S.orbits()))
H = S.subgroup([S((0,1,2))])
show(lambda: (H.orbit(1), H.orbits(), H.stabilizer(1).order(), H.orbit(2)))
`;
  const stdout = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.deepEqual(stdout.trim().split("\n"), [
    "(True, (0,1,2), (1,2,3))",
    "KeyError",
    "KeyError",
    "(True, (0,2,1))",
    "KeyError",
    "(0,2,3,1)",
    "(1, 7, 'bcad', [6, 7, 5], (6, 7, 5))",
    "ValueError",
    "(6, (1, 3, 0, 2), ((0, 1, 2, 3),))",
    "(6, (0, 1, 2, 3), ((0, 1, 2, 3),))",
    "((1, 2, 0), ((0, 1, 2), (3,)), 1, (1, 0, 2))",
  ]);
});

test("a list of images on a set whose order is not known is refused, not guessed", () => {
  // Sage 10.10 has 1 for D, 2 for {1,8} and {1,8,1/2}, 4 for the frozenset: the order of a set depends on its history,
  // which the command line's sets don't keep.
  const src = `
def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

P = PermutationGroup
D = {1,2,3,4,8}; D.remove(2); D.remove(3); D.remove(4)
G = P([(1,8)], domain={1,8})
show(lambda: P([[1,8]], domain=D).order())
show(lambda: P([[1,8]], domain={1,8}).order())
show(lambda: P([[1,8,16,24,32]], domain=frozenset({1,8,16,24,32})).order())
show(lambda: P([[1/2,1,8]], domain={1,8,1/2}).order())
show(lambda: G([8,1]))
show(lambda: [8,1] in G)
show(lambda: G.subgroup([(1,8)])([8,1]))
show(lambda: SymmetricGroup(G.domain())([8,1]))
show(lambda: (P([(1,8)], domain=D).order(), P([(1/2,1)], domain={1,8,1/2}).order(), G((1,8)) == G.gen(0), (1,8) in G, G([]).order()))
show(lambda: P([[1,8]], domain=sorted(D)).order())
E = {8,1,2}; H = P([list(E)], domain=E)
show(lambda: (H.order(), P([list(frozenset(E))], domain=frozenset(E)).order(), list(E) in H.subgroup([])))
show(lambda: P([[1,8,2]], domain=E).order())
`;
  const stdout = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.deepEqual(stdout.trim().split("\n"), [...Array(8).fill("RuntimeError"), "(2, 2, True, True, 1)", "1", "(1, 1, True)", "RuntimeError"]);
});
