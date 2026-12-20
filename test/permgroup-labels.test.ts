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
