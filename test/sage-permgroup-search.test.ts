import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

function sage(program: string, timeout: number): string {
  const cli = __dirname + "/../src/cli.js";
  const result = spawnSync(process.execPath, [cli, "--sage", "-c", program], { encoding: "utf8", timeout });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  return result.stdout;
}

const GROUPS = `
def P(gens, n): return PermutationGroup(gens, domain=range(1, n + 1))
def on(points): return [tuple(points), tuple(points[:2])]
`;

// These ran for minutes or without end when the search didn't compare the
// orbits left at each step or tried its candidates out of order. The time
// allowed is many times what they take (a few seconds together).
test("set stabilizers and intersections on 60 points finish", () => {
  const out = sage(GROUPS + `
half = factorial(30)^2
print(SymmetricGroup(60).stabilizer([1..30], action='OnSets').order() == half)
print(AlternatingGroup(60).stabilizer(range(1, 60, 2), action='OnSets').order() == half / 2)
Y = P(on([1..30]) + on([31..60]), 60)
print(Y.intersection(P(on(range(1, 60, 2)) + on(range(2, 61, 2)), 60)).order() == factorial(15)^4)
W = P([(1, 2), [tuple(range(1, 60, 2)), tuple(range(2, 61, 2))], [(1, 3), (2, 4)]], 60)
print(W.stabilizer([1..30], action='OnSets').order() == 2^30 * factorial(15)^2)
print(W.stabilizer(range(1, 60, 2), action='OnSets').order() == factorial(30))
D = P([[tuple([1..30]), tuple([31..60])], [(1, 2), (31, 32)]], 60)
print(D.stabilizer([1..10] + [36..50], action='OnSets').order() == factorial(5)^2 * factorial(10)^2)
`, 120000);
  assert.equal(out, "True\n".repeat(6));
});

test("set stabilizers and intersections equal the elements filtered one by one", () => {
  const out = sage(GROUPS + `
import random
random.seed(int(7))
pool = [
    (8, [(1, 2), [(1, 3, 5, 7), (2, 4, 6, 8)], [(1, 3), (2, 4)]]),
    (8, [(1, 2, 3, 4), (1, 2), [(1, 5), (2, 6), (3, 7), (4, 8)]]),
    (8, [[(1, 2, 3, 4), (5, 6, 7, 8)], [(1, 2), (5, 6)]]),
    (8, [(1, 2, 3, 4), (1, 2), (5, 6, 7, 8), (5, 6)]),
    (8, [[(1, 2), (7, 8)], (1, 2, 3), (1, 2, 3, 4)]),
    (8, [tuple(g.cycle_tuples()) for g in PSL(2, 7).gens()]),
    (9, [tuple(g.cycle_tuples()) for g in MathieuGroup(9).gens()]),
    (7, on([1..7])), (6, [(1, 2, 3), (2, 3, 4), (4, 5, 6)]), (5, [(1, 2, 3), (4, 5)]), (9, [(1, 2, 3, 4, 5, 6, 7, 8, 9)]),
]
def shuffled():
    n, gens = random.choice(pool)
    p = list(range(1, n + 1)); random.shuffle(p)
    return P([tuple(tuple(p[x - 1] for x in c) for c in (g if isinstance(g[0], (tuple, list)) else [g])) for g in gens], n)
def images(G): return set(tuple(g._im) + tuple(range(len(g._im), 9)) for g in G.list())
bad = 0
for i in range(120):
    G, K = shuffled(), shuffled()
    a, b = images(G), images(K)
    bad += images(G.intersection(K)) != a & b
    s = random.sample(range(1, G.degree() + 1), random.randint(0, G.degree()))
    H = G.stabilizer(s, action='OnSets')
    want = set(g for g in a if set(g[x - 1] + 1 for x in s) == set(s))
    bad += images(H) != want or H.order() != len(want)
print(bad)
`, 180000);
  assert.equal(out, "0\n");
});

test("a trivial group's answer for a repeated point survives copy and pickle", () => {
  const out = sage(`
import copy, pickle
S = SymmetricGroup(3); C = CyclicPermutationGroup(3)
def answer(G):
    try:
        return str(G.orbit((1, 1), action='OnSets')) + str(G.stabilizer([1, 1], action='OnSets').order())
    except Exception as error:
        return type(error).__name__
def makes(G):
    return [copy.copy(G), copy.deepcopy(G)] + [pickle.loads(pickle.dumps(G, k)) for k in range(int(5))]
trivial = [S.subgroup([]), S.stabilizer(1).stabilizer(2), C.stabilizer([1], action='OnSets'), S.subgroups()[0],
           S.normal_subgroups()[-1], S.subgroup([]).subgroup([]), C.intersection(PermutationGroup([(1,2)])), SymmetricGroup(1)]
print(set(answer(x) for G in trivial for x in [G] + makes(G)))
others = [PermutationGroup([]), PermutationGroup([()]), S.subgroup([S.one()]), CyclicPermutationGroup(1), S, S.stabilizer(1)]
print(set(answer(x) for G in others for x in [G] + makes(G)))
`, 60000);
  assert.equal(out, "{'({1},)1'}\n{'GAPError'}\n");
});

test("subgroups from every method know their group, after copy and pickle too", () => {
  // (Sage pickles these with protocols 2 to 5 only and cannot deepcopy them)
  const out = sage(`
import copy, pickle
x = polygen(QQ)
def makes(H):
    return [copy.copy(H), copy.deepcopy(H)] + [pickle.loads(pickle.dumps(H, k)) for k in range(int(6))]
bad = []
for G in [SymmetricGroup(4), PermutationGroup([(1,2,3,4), (1,2)]), TransitiveGroup(4, 3), PSL(2, 5), PGL(2, 3), PSL(3, 2),
          PSL(2, 7).stabilizer(3), NumberField(x^3 - 2, 'a').galois_group()]:
    g = G.gens()[0]
    inner = [G.center(), G.centralizer(g), G.normalizer(G.subgroup([g])), G.stabilizer(1), G.stabilizer(2),
             G.stabilizer([1, 2], action='OnSets')] + G.derived_series() + G.subgroups()[:12] + G.normal_subgroups()
    own = [G.commutator(), G.intersection(G), G.intersection(G.stabilizer(1))]
    # (a stabilizer in a stabilizer belongs to the latter)
    first = G.stabilizer(1)
    for A, H in [(G, H) for H in inner] + [(first, first.stabilizer(2))] + [(None, H) for H in own]:
        for y in [H] + makes(H):
            K = (A or G).subgroup(y.gens())
            if not (type(y) is type(H) and y == H and H == y and str(y) == str(H) and y.order() == H.order()
                    and hasattr(y, 'ambient_group') == (A is not None)
                    and (A is None or K == y and y == K and y.ambient_group() == A)):
                bad.append((str(G), str(H)))
print(bad[:3])
`, 180000);
  assert.equal(out, "[]\n");
});

test("a centralizer and a normalizer match points, not positions, across domains", () => {
  // (Sage 10.10 gives (3,4) and the whole group: sage-tests/test_permgroup_labels.deviations.md)
  const out = sage(`
C = SymmetricGroup([2,3,4]).centralizer(SymmetricGroup(4)((2,3)))
N = SymmetricGroup([3,4,5]).normalizer(SymmetricGroup(4))
print(C.gens(), C.order(), N.gens(), N.order())
for G, H in [(SymmetricGroup([2,3,4]), SymmetricGroup(4)), (SymmetricGroup(4), SymmetricGroup([2,3,4])), (SymmetricGroup(['a','b']), SymmetricGroup(['a','b']))]:
    try:
        print(G.intersection(H))
    except NotImplementedError:
        print('refused')
`, 60000);
  assert.equal(out, "((2,3),) 2 ((3,4),) 2\nrefused\nrefused\nrefused\n");
});
