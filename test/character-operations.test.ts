import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const sage = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", program], { encoding: "utf8" }).trim().split("\n");

test("Sage 10.10 cycle_type returns a partition", () => {
  assert.deepEqual(sage(`
G = SymmetricGroup(3); reps = [G.one(), G('(1,2)'), G('(1,2,3)')]
print([p.cycle_type().to_exp() for p in reps])
for f in [lambda: [p.cycle_type().count(1) for p in reps], lambda: sorted(p.cycle_type().count(1) for p in AlternatingGroup(4))]:
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)
print([list(p.cycle_type()).count(1) - 1 for p in reps], len({p.cycle_type() for p in DihedralGroup(6)}))
g = SymmetricGroup(7)('(1,2,3)(4,5)'); t = g.cycle_type()
print(t, t == [3, 2, 1, 1], [3, 2, 1, 1] == t, t == (3, 2, 1, 1), t.to_exp(), t.to_exp(5), g.cycle_type(singletons=False).to_exp())
K = SymmetricGroup(7); a = K.conjugacy_class(t); b = K.conjugacy_class([3, 2, 1, 1]); c = K.conjugacy_class(g)
print(a, a == b, b == c, c == a, g in b, a.cardinality())
`), [
    "[[3], [1, 1], [0, 0, 1]]",
    "AttributeError",
    "AttributeError",
    "[2, 0, -1] 5",
    "[3, 2, 1, 1] True True False [2, 1, 1] [2, 1, 1, 0, 0] [0, 1, 1]",
    "Conjugacy class of cycle type [3, 2, 1, 1] in Symmetric group of order 7! as a permutation group True True True True 420",
  ]);
});

test("Sage 10.10 restriction and induction of class functions", () => {
  assert.deepEqual(sage(`
G = SymmetricGroup(3); chi = G.character([2, 0, -1]); H = AlternatingGroup(3)
r = chi.restrict(H)
print(r, r.values(), r.norm(), r.is_irreducible(), [(m, c.values()) for m, c in r.decompose()])
print(H.trivial_character().induct(G).values(), H.irreducible_characters()[1].induct(G).values(), r.induct(G).values())
S = G.stabilizer(1); p = S.trivial_character().induct(G)
print(chi.restrict(S).values(), p.values(), [(m, c.values()) for m, c in p.decompose()], chi.restrict(S).induct(G).norm())
D = DihedralGroup(4); C = D.subgroup([D.gen(0)])
print(C.trivial_character().induct(D).values(), sorted(c.induct(D).is_irreducible() for c in C.irreducible_characters()))
for K in [D, AlternatingGroup(4), PSL(2, 7), AlternatingGroup(6), DihedralGroup(9)]:
    print(K.stabilizer(1).trivial_character().induct(K).values())
print([c.restrict(AlternatingGroup(4)).norm() for c in SymmetricGroup(4).irreducible_characters()])
print([c.restrict(DihedralGroup(5)).values() for c in AlternatingGroup(5).irreducible_characters() if c.degree() == 4])
for f in [lambda: chi.restrict(SymmetricGroup(4)), lambda: chi.induct(H), lambda: chi.induct(CyclicPermutationGroup(5)), lambda: chi.restrict(3), lambda: chi.induct('a'), lambda: chi.restrict(None), lambda: chi.induct(None)]:
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)
`), [
    "Character of Alternating group of order 3!/2 as a permutation group [2, -1, -1] 2 False [(1, [1, -zeta3 - 1, zeta3]), (1, [1, zeta3, -zeta3 - 1])]",
    "[2, 0, 2] [2, 0, -1] [4, 0, -2]",
    "[2, 0] [3, 1, 0] [(1, [1, 1, 1]), (1, [2, 0, -1])] 6",
    "[2, 0, 0, 2, 2] [False, False, True, True]",
    "[4, 2, 0, 0, 0]",
    "[4, 0, 1, 1]",
    "[8, 2, 1, 1, 0, 0]",
    "[6, 2, 3, 0, 0, 1, 1]",
    "[9, 1, 0, 0, 0, 0]",
    "[1, 1, 2, 1, 1]",
    "[[4, 0, -1, -1]]",
    "GAPError",
    "GAPError",
    "GAPError",
    "GAPError",
    "GAPError",
    "AttributeError",
    "AttributeError",
  ]);
});

// Isaacs, Character Theory of Finite Groups, lemma 5.2 and problem 5.1. The values
// are also compared with the defining sum over the whole group.
test("Frobenius reciprocity and transitive induction over all subgroup pairs", () => {
  assert.deepEqual(sage(`
def check(G):
    E = G.list(); subgroups = {}
    for a in E:
        for b in E:
            H = PermutationGroup([a, b], domain=G.domain())
            subgroups.setdefault(frozenset(H.list()), H)
    X = G.irreducible_characters(); pairs = sums = 0
    for k, H in subgroups.items():
        for y in H.irreducible_characters():
            f = y.induct(G)
            assert f.degree() == y.degree()*G.order()/H.order()
            assert all(f.scalar_product(x) == y.scalar_product(x.restrict(H)) for x in X)
            for g, v in zip(G.conjugacy_classes_representatives(), f.values()):
                assert v == sum(y(x*g*x^-1) for x in E if x*g*x^-1 in k)/len(k)
                sums += 1
        for l, K in subgroups.items():
            if l <= k:
                pairs += 1
                for z in K.irreducible_characters():
                    assert z.induct(H).induct(G) == z.induct(G)
                assert all(x.restrict(H).restrict(K) == x.restrict(K) for x in X)
    return len(subgroups), pairs, sums
print([check(G) for G in [SymmetricGroup(4), QuaternionGroup(), DihedralGroup(4)]])
`), ["[(30, 150, 475), (6, 18, 100), (10, 34, 140)]"]);
});

test("Sage 10.10 tensor products and Adams operations", () => {
  assert.deepEqual(sage(`
G = SymmetricGroup(3); chi = G.character([2, 0, -1]); C = CyclicPermutationGroup(3); c = C.irreducible_characters()[1]
print(chi.tensor_product(chi).values(), chi.tensor_product(G.character([1, -1, 1])).values(), c.tensor_product(c).values())
print([chi.adams_operation(k).values() for k in range(-3, 7)], [c.adams_operation(k).values() for k in [2, -1, 0, 10^30 + 1]])
print([x.adams_operation(2).values() for x in AlternatingGroup(6).irreducible_characters()])
print(sorted(str(x.adams_operation(5).values()) for x in DihedralGroup(9).irreducible_characters()))
A = AlternatingGroup(4)
for f in [lambda: chi.tensor_product(chi, chi), lambda: chi.tensor_product(A.trivial_character()), lambda: chi.tensor_product(2), lambda: chi.tensor_product(None), lambda: chi*A.trivial_character(), lambda: chi.scalar_product(A.trivial_character()), lambda: chi.scalar_product(1), lambda: chi - 'a', lambda: chi.adams_operation(2.0), lambda: chi.adams_operation(3/2), lambda: chi.symmetric_power(3/2), lambda: chi.exterior_power(None)]:
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)
print(chi.symmetric_power(n=2).values(), chi.symmetric_power(2.0).values(), chi.exterior_power('2').values())
print([(x.symmetric_power(3).values(), x.exterior_power(3).values(), x.determinant_character().values()) for x in AlternatingGroup(6).irreducible_characters()])
`), [
    "[4, 0, 1] [2, 0, -1] [1, -zeta3 - 1, zeta3]",
    "[[2, 0, 2], [2, 2, -1], [2, 0, -1], [2, 2, 2], [2, 0, -1], [2, 2, -1], [2, 0, 2], [2, 2, -1], [2, 0, -1], [2, 2, 2]] [[1, -zeta3 - 1, zeta3], [1, -zeta3 - 1, zeta3], [1, 1, 1], [1, -zeta3 - 1, zeta3]]",
    "[[1, 1, 1, 1, 1, 1, 1], [5, 5, 2, -1, 1, 0, 0], [9, 9, 0, 0, 1, -1, -1], [5, 5, -1, 2, 1, 0, 0], [10, 10, 1, 1, -2, 0, 0], [8, 8, -1, -1, 0, -zeta5^3 - zeta5^2, zeta5^3 + zeta5^2 + 1], [8, 8, -1, -1, 0, zeta5^3 + zeta5^2 + 1, -zeta5^3 - zeta5^2]]",
    "['[1, -1, 1, 1, 1, 1]', '[1, 1, 1, 1, 1, 1]', '[2, 0, -1, -1, 2, -1]', '[2, 0, -zeta9^4 + zeta9^2 - zeta9, zeta9^5 + zeta9^4, -1, -zeta9^5 - zeta9^2 + zeta9]', '[2, 0, -zeta9^5 - zeta9^2 + zeta9, -zeta9^4 + zeta9^2 - zeta9, -1, zeta9^5 + zeta9^4]', '[2, 0, zeta9^5 + zeta9^4, -zeta9^5 - zeta9^2 + zeta9, -1, -zeta9^4 + zeta9^2 - zeta9]']",
    "TypeError",
    "GAPError",
    "GAPError",
    "AttributeError",
    "GAPError",
    "GAPError",
    "GAPError",
    "NotImplementedError",
    "TypeError",
    "TypeError",
    "TypeError",
    "GAPError",
    "[3, 1, 0] [3, 1, 0] [1, -1, 1]",
    "[([1, 1, 1, 1, 1, 1, 1], [0, 0, 0, 0, 0, 0, 0], [1, 1, 1, 1, 1, 1, 1]), ([35, 3, 5, 2, -1, 0, 0], [10, -2, 1, 1, 0, 0, 0], [1, 1, 1, 1, 1, 1, 1]), ([165, 5, 3, 3, 1, 0, 0], [84, -4, 3, 3, 0, -1, -1], [1, 1, 1, 1, 1, 1, 1]), ([35, 3, 2, 5, -1, 0, 0], [10, -2, 1, 1, 0, 0, 0], [1, 1, 1, 1, 1, 1, 1]), ([220, -12, 4, 4, 0, 0, 0], [120, 8, 3, 3, 0, 0, 0], [1, 1, 1, 1, 1, 1, 1]), ([120, 0, 3, 3, 0, 0, 0], [56, 0, 2, 2, 0, 1, 1], [1, 1, 1, 1, 1, 1, 1]), ([120, 0, 3, 3, 0, 0, 0], [56, 0, 2, 2, 0, 1, 1], [1, 1, 1, 1, 1, 1, 1])]",
  ]);
});

// Degrees of symmetric and exterior powers, V tensor V = Sym^2 + Alt^2, and
// Serre, Linear Representations of Finite Groups, 2.1: psi^2 = Sym^2 - Alt^2.
test("character powers have the right degrees and add up", () => {
  assert.deepEqual(sage(`
for G in [PSL(2, 7), AlternatingGroup(6), DihedralGroup(9), DiCyclicGroup(5)]:
    for x in G.irreducible_characters():
        s, a, d = x.symmetric_power(2), x.exterior_power(2), int(x.degree())
        assert s + a == x.tensor_product(x) and s - a == x.adams_operation(2)
        assert [x.symmetric_power(k).degree() for k in [2, 3]] == [binomial(d + 1, 2), binomial(d + 2, 3)]
        assert [x.exterior_power(k).degree() for k in [2, 3, d + 1]] == [binomial(d, 2), binomial(d, 3), 0]
        assert x.adams_operation(2).adams_operation(3) == x.adams_operation(6)
        assert x.exterior_power(d) == x.determinant_character()
    print(G.order())
`), ["168", "360", "18", "20"]);
});

// Values at powers of one element, beside the original function's. They
// distinguish the class of h from those of h^-1 and h^2, which the lists of
// values alone do not: a Galois conjugation permutes the characters.
test("Sage 10.10 restriction and induction keep h apart from its powers", () => {
  assert.deepEqual(sage(`
def powers(x, g, ks):
    return [str(x(g^k)) for k in ks]
def fusion(G, H, h, ks):
    # (each restriction beside its character's own values at the same powers)
    for r in sorted((powers(x, G(h), ks), powers(x.restrict(H), H(h), ks)) for x in G.irreducible_characters()):
        print(r)
    for r in sorted((powers(y, H(h), ks), powers(y.induct(G), G(h), ks)) for y in H.irreducible_characters()):
        print(r)
F = PermutationGroup(['(1,2,3,4,5,6,7)', '(2,3,5)(4,7,6)'])
fusion(AlternatingGroup(5), PermutationGroup(['(1,2,3,4,5)']), '(1,2,3,4,5)', [1, 2, -1])
fusion(F, PermutationGroup(['(1,2,3,4,5,6,7)']), '(1,2,3,4,5,6,7)', [1, 2, 3, -1])
fusion(F, PermutationGroup(['(2,3,5)(4,7,6)']), '(2,3,5)(4,7,6)', [1, -1])
fusion(DihedralGroup(7), PermutationGroup(['(1,2,3,4,5,6,7)']), '(1,2,3,4,5,6,7)', [1, 2, 3, -1])
h = '(2,3,5,4,7,8,6)'; fusion(PSL(2, 7), PermutationGroup([h]), h, [1, 2, 3, -1])
`), [
    "(['-1', '-1', '-1'], ['-1', '-1', '-1'])",
    "(['-zeta5^3 - zeta5^2', 'zeta5^3 + zeta5^2 + 1', '-zeta5^3 - zeta5^2'], ['-zeta5^3 - zeta5^2', 'zeta5^3 + zeta5^2 + 1', '-zeta5^3 - zeta5^2'])",
    "(['0', '0', '0'], ['0', '0', '0'])",
    "(['1', '1', '1'], ['1', '1', '1'])",
    "(['zeta5^3 + zeta5^2 + 1', '-zeta5^3 - zeta5^2', 'zeta5^3 + zeta5^2 + 1'], ['zeta5^3 + zeta5^2 + 1', '-zeta5^3 - zeta5^2', 'zeta5^3 + zeta5^2 + 1'])",
    "(['-zeta5^3 - zeta5^2 - zeta5 - 1', 'zeta5^3', 'zeta5'], ['-zeta5^3 - zeta5^2 - 1', 'zeta5^3 + zeta5^2', '-zeta5^3 - zeta5^2 - 1'])",
    "(['1', '1', '1'], ['2', '2', '2'])",
    "(['zeta5', 'zeta5^2', '-zeta5^3 - zeta5^2 - zeta5 - 1'], ['-zeta5^3 - zeta5^2 - 1', 'zeta5^3 + zeta5^2', '-zeta5^3 - zeta5^2 - 1'])",
    "(['zeta5^2', '-zeta5^3 - zeta5^2 - zeta5 - 1', 'zeta5^3'], ['zeta5^3 + zeta5^2', '-zeta5^3 - zeta5^2 - 1', 'zeta5^3 + zeta5^2'])",
    "(['zeta5^3', 'zeta5', 'zeta5^2'], ['zeta5^3 + zeta5^2', '-zeta5^3 - zeta5^2 - 1', 'zeta5^3 + zeta5^2'])",
    "(['-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1', 'zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7'], ['-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1', 'zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7'])",
    "(['1', '1', '1', '1'], ['1', '1', '1', '1'])",
    "(['1', '1', '1', '1'], ['1', '1', '1', '1'])",
    "(['1', '1', '1', '1'], ['1', '1', '1', '1'])",
    "(['zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7', '-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1'], ['zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7', '-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1'])",
    "(['-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - zeta7 - 1', 'zeta7^5', 'zeta7^4', 'zeta7'], ['-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1', 'zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7'])",
    "(['1', '1', '1', '1'], ['3', '3', '3', '3'])",
    "(['zeta7', 'zeta7^2', 'zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - zeta7 - 1'], ['zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7', '-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1'])",
    "(['zeta7^2', 'zeta7^4', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - zeta7 - 1', 'zeta7^5'], ['zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7', '-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1'])",
    "(['zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - zeta7 - 1', 'zeta7^2', 'zeta7^4'], ['-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1', 'zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7'])",
    "(['zeta7^4', 'zeta7', 'zeta7^5', 'zeta7^3'], ['zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7', '-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1'])",
    "(['zeta7^5', 'zeta7^3', 'zeta7', 'zeta7^2'], ['-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1', 'zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7'])",
    "(['-zeta3 - 1', 'zeta3'], ['-zeta3 - 1', 'zeta3'])",
    "(['0', '0'], ['0', '0'])",
    "(['0', '0'], ['0', '0'])",
    "(['1', '1'], ['1', '1'])",
    "(['zeta3', '-zeta3 - 1'], ['zeta3', '-zeta3 - 1'])",
    "(['-zeta3 - 1', 'zeta3'], ['-zeta3 - 1', 'zeta3'])",
    "(['1', '1'], ['1', '1'])",
    "(['zeta3', '-zeta3 - 1'], ['zeta3', '-zeta3 - 1'])",
    "(['-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1', 'zeta7^5 + zeta7^2', 'zeta7^4 + zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1'], ['-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1', 'zeta7^5 + zeta7^2', 'zeta7^4 + zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1'])",
    "(['1', '1', '1', '1'], ['1', '1', '1', '1'])",
    "(['1', '1', '1', '1'], ['1', '1', '1', '1'])",
    "(['zeta7^4 + zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1', 'zeta7^5 + zeta7^2', 'zeta7^4 + zeta7^3'], ['zeta7^4 + zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1', 'zeta7^5 + zeta7^2', 'zeta7^4 + zeta7^3'])",
    "(['zeta7^5 + zeta7^2', 'zeta7^4 + zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1', 'zeta7^5 + zeta7^2'], ['zeta7^5 + zeta7^2', 'zeta7^4 + zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1', 'zeta7^5 + zeta7^2'])",
    "(['-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - zeta7 - 1', 'zeta7^5', 'zeta7^4', 'zeta7'], ['-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1', 'zeta7^5 + zeta7^2', 'zeta7^4 + zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1'])",
    "(['1', '1', '1', '1'], ['2', '2', '2', '2'])",
    "(['zeta7', 'zeta7^2', 'zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - zeta7 - 1'], ['-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1', 'zeta7^5 + zeta7^2', 'zeta7^4 + zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1'])",
    "(['zeta7^2', 'zeta7^4', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - zeta7 - 1', 'zeta7^5'], ['zeta7^5 + zeta7^2', 'zeta7^4 + zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1', 'zeta7^5 + zeta7^2'])",
    "(['zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - zeta7 - 1', 'zeta7^2', 'zeta7^4'], ['zeta7^4 + zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1', 'zeta7^5 + zeta7^2', 'zeta7^4 + zeta7^3'])",
    "(['zeta7^4', 'zeta7', 'zeta7^5', 'zeta7^3'], ['zeta7^4 + zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1', 'zeta7^5 + zeta7^2', 'zeta7^4 + zeta7^3'])",
    "(['zeta7^5', 'zeta7^3', 'zeta7', 'zeta7^2'], ['zeta7^5 + zeta7^2', 'zeta7^4 + zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - 1', 'zeta7^5 + zeta7^2'])",
    "(['-1', '-1', '-1', '-1'], ['-1', '-1', '-1', '-1'])",
    "(['-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1', 'zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7'], ['-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1', 'zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7'])",
    "(['0', '0', '0', '0'], ['0', '0', '0', '0'])",
    "(['1', '1', '1', '1'], ['1', '1', '1', '1'])",
    "(['1', '1', '1', '1'], ['1', '1', '1', '1'])",
    "(['zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7', '-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1'], ['zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7', '-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1'])",
    "(['-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - zeta7 - 1', 'zeta7^5', 'zeta7^4', 'zeta7'], ['-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1', 'zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7'])",
    "(['1', '1', '1', '1'], ['3', '3', '3', '3'])",
    "(['zeta7', 'zeta7^2', 'zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - zeta7 - 1'], ['zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7', '-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1'])",
    "(['zeta7^2', 'zeta7^4', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - zeta7 - 1', 'zeta7^5'], ['zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7', '-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1'])",
    "(['zeta7^3', '-zeta7^5 - zeta7^4 - zeta7^3 - zeta7^2 - zeta7 - 1', 'zeta7^2', 'zeta7^4'], ['-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1', 'zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7'])",
    "(['zeta7^4', 'zeta7', 'zeta7^5', 'zeta7^3'], ['zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7', '-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1'])",
    "(['zeta7^5', 'zeta7^3', 'zeta7', 'zeta7^2'], ['-zeta7^4 - zeta7^2 - zeta7 - 1', '-zeta7^4 - zeta7^2 - zeta7 - 1', 'zeta7^4 + zeta7^2 + zeta7', 'zeta7^4 + zeta7^2 + zeta7'])",
  ]);
});

// Every row of sage-tests/test_character_operations.deviations.md
test("deviations: class functions on equal groups, and induction of fractional values", () => {
  assert.deepEqual(sage(`
def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)
G = SymmetricGroup(4); H = PermutationGroup(['(1,2,3,4)', '(1,2)']); A = AlternatingGroup(4)
S = G.subgroup([G('(1,2,3)'), G('(2,3,4)')])
chi = G.irreducible_characters()[3]; eta = H.irreducible_characters()[3]; a = A.irreducible_characters()[1]
s = S.trivial_character(); t = A.trivial_character()
print(G == H, chi.values(), eta.values(), all(chi(g) == eta(H(g)) for g in G))
print((chi + eta).values(), (chi - eta).values(), chi == eta)
show(lambda: (chi + a).values())
show(lambda: (a + chi).values())
print(chi.tensor_product(eta).values(), (chi*eta).values(), chi.scalar_product(eta))
print(s.tensor_product(t).values(), (s*t).values(), (t*s).values(), s.scalar_product(t))
print(ClassFunction(A, [1/3, 3, 5, 7]).induct(G).values(), ClassFunction(A, [1, 1, 1/2, 1]).induct(G).values())
# as in Sage 10.10
print(S == A, A == S, (s + t).values(), (t + s).values(), (s - t).values(), s == t, t == s)
print(ClassFunction(A, [1/2, 3, 5, 7]).induct(G).values(), ClassFunction(A, [1, 1, 1/2, 1/2]).induct(G).values())
`), [
    "True [3, 1, -1, 0, -1] [3, 1, 0, -1, -1] True",
    "[6, 2, -2, 0, -2] [0, 0, 0, 0, 0] True",
    "GAPError",
    "GAPError",
    "[9, 1, 1, 0, 1] [9, 1, 1, 0, 1] 1",
    "[1, 1, 1, 1] [1, 1, 1, 1] [1, 1, 1, 1] 1",
    "[2/3, 0, 6, 12, 0] [2, 0, 2, 3/2, 0]",
    "False True [2, 2, 2, 2] [2, 2, 2, 2] [0, 0, 0, 0] False True",
    "[1, 0, 6, 12, 0] [2, 0, 2, 1, 0]",
  ]);
});

test("memory refusals come before the work", () => {
  const program = `
def show(f):
    try:
        f(); print("no refusal")
    except MemoryError as e:
        print(" ".join(str(e).split())[:130])
show(lambda: Partition([10^12]).to_exp())
show(lambda: SymmetricGroup(3).one().cycle_type().to_exp(10^12))
f = SymmetricGroup(2).trivial_character()
for G in [SymmetricGroup(200), SymmetricGroup(1000), AlternatingGroup(200)]:
    show(lambda: SymmetricGroup(1).trivial_character().induct(G))
show(lambda: f.induct(SymmetricGroup(200)))
`;
  // (each induction took minutes before the refusal when it came last)
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", program], { encoding: "utf8", timeout: 60000 }).trim().split("\n");
  assert.equal(out.length, 6);
  for (const l of out.slice(0, 2)) assert.match(l, /^Not enough memory for this computation. An enumeration of 1000000000000 elements/);
  for (const l of out.slice(2)) assert.match(l, /^Not enough memory for this computation. Symmetric group classes/);
});

test("symmetric and alternating groups: orders, membership and inclusion without a stabilizer chain", () => {
  assert.deepEqual(sage(`
print([SymmetricGroup(n).order() for n in range(8)], [AlternatingGroup(n).order() for n in range(8)])
print(all(PermutationGroup(G.gens()).order() == G.order() for n in range(3, 12) for G in [SymmetricGroup(n), AlternatingGroup(n)]))
A = AlternatingGroup(5); S = SymmetricGroup(5)
print(['(1,2)' in A, '(1,2)(3,4)' in A, '(1,2,6)' in A, '(1,2)' in S, '(1,6)' in S])
print(A.is_subgroup(S), S.is_subgroup(A), SymmetricGroup(6).cardinality(), AlternatingGroup(6).cardinality())
x = S.trivial_character()
for f in [lambda: AlternatingGroup(6).trivial_character().restrict(S), lambda: x.induct(AlternatingGroup(7)), lambda: x.restrict(SymmetricGroup(6)), lambda: AlternatingGroup(6).trivial_character().restrict(AlternatingGroup(7))]:
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)
print(latex(S('(1,2,3)').cycle_type()), latex([3, 1, 1]), latex(Partition([])))
`), [
    "[1, 1, 2, 6, 24, 120, 720, 5040] [1, 1, 1, 3, 12, 60, 360, 2520]",
    "True",
    "[False, True, False, True, False]",
    "True False 720 360",
    "GAPError", "GAPError", "GAPError", "GAPError",
    "\\left[3, 1, 1\\right] \\left[3, 1, 1\\right] \\left[\\right]",
  ]);
});

// The first table of sage-tests/test_character_operations.deviations.md
test("deviations: restriction, induction and sums go by the points of the groups, not by their places", () => {
  assert.deepEqual(sage(`
def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)
S4 = SymmetricGroup(4); L = SymmetricGroup(['a','b','c','d']); M = SymmetricGroup([2,3,4]); Q = PermutationGroup([(3,4)])
P = PermutationGroup([('a','b','c')], domain=['a','b','c','d'])
s = S4.irreducible_characters()[3]; l = L.irreducible_characters()[3]; m = M.irreducible_characters()[1]; q = Q.trivial_character()
print(q.induct(M).values(), m.restrict(Q).values())
for f in [lambda: s.restrict(L), lambda: l.restrict(S4), lambda: P.trivial_character().induct(S4), lambda: s + l]:
    show(f)
f = q.induct(M); E = M.list(); K = [M.one(), M((3,4))]
print(all(f(g) == sum(1 for x in E if x*g*x^-1 in K)/2 for g in E))
print(l.restrict(P).values(), P.trivial_character().induct(L).values(), s.restrict(M).values(), m.induct(S4).values())
A, B = [PermutationGroup([('a','b'), ('c','d')], domain=d, canonicalize=False) for d in (['a','b','c','d'], ['c','d','a','b'])]
print(A == B, all((x + y)(g) == x(g) + y(B(g)) for x in A.irreducible_characters() for y in B.irreducible_characters() for g in A))
`), [
    "[3, 1, 0] [2, 0]",
    "GAPError", "GAPError", "GAPError", "GAPError",
    "True",
    "[3, 0, 0] [8, 0, 0, 2, 0] [3, 1, 0] [8, 0, 0, -1, 0]",
    "True True",
  ]);
});

// The second table of sage-tests/test_character_operations.deviations.md
test("deviations: class functions on groups that move different points have no product", () => {
  assert.deepEqual(sage(`
def kinds(x, y):
    out = []
    for f in [lambda: x*y, lambda: y*x, lambda: x.tensor_product(y), lambda: x.scalar_product(y), lambda: y.scalar_product(x), lambda: x + y, lambda: y + x, lambda: x - y]:
        try:
            r = f(); out.append(r.values() if hasattr(r, 'values') else r)
        except Exception as e:
            out.append(type(e).__name__)
    return out if len(set(map(str, out))) > 1 else out[:1]
S4 = SymmetricGroup(4); x = S4.subgroup([S4((1,2,3))]).trivial_character()
for H in [PermutationGroup([('a','b','c')]), PermutationGroup([('a','b','c')], domain=['b','c','a']), PermutationGroup([(4,5,6)], domain=[4,5,6]), PermutationGroup([(4,5,6)]), PermutationGroup([(1,2,4)])]:
    print(kinds(x, H.trivial_character()))
print(kinds(PermutationGroup([('a','b')]).character([1,-1]), PermutationGroup([('c','d')]).character([1,-1])))
print(kinds(SymmetricGroup(3).subgroup([(1,2)]).character([1,-1]), SymmetricGroup(['a','b']).character([1,-1])))
# the same permutations, on other domains
for H in [PermutationGroup([(1,2,3)]), PermutationGroup([(1,2,3)], domain=[1..5]), PermutationGroup([(1,2,3)], domain=[3,1,2]), PermutationGroup([(1,2,3)], domain=[1,2,3,'a']), AlternatingGroup(3)]:
    print(kinds(x, H.trivial_character()))
# == goes by places, as in Sage
y = PermutationGroup([('a','b','c')]).trivial_character(); print(x == y, y == x, x != y)
`), [
    // (== goes by places: Sage and Sagebrush add the values of such groups, and multiply none)
    ...Array(3).fill("['GAPError', 'GAPError', 'GAPError', 'GAPError', 'GAPError', [2, 2, 2], [2, 2, 2], [0, 0, 0]]"),
    "['GAPError']", "['GAPError']",
    ...Array(2).fill("['GAPError', 'GAPError', 'GAPError', 'GAPError', 'GAPError', [2, -2], [2, -2], [0, 0]]"),
    ...Array(5).fill("[[1, 1, 1], [1, 1, 1], [1, 1, 1], 1, 1, [2, 2, 2], [2, 2, 2], [0, 0, 0]]"),
    "False True True",
  ]);
});

test("Sage 10.10 character powers of NumPy numbers", () => {
  assert.deepEqual(sage(`
import numpy as np
s = SymmetricGroup(3).character([2, 0, -1])
print(s.symmetric_power(np.int64(2)).values(), s.exterior_power(np.float64(2)).values(), s.adams_operation(np.int64(5)).values(), s.adams_operation(np.bool_(True)).values())
for k in [np.float32(2), np.array(2)]:
    for f in [s.symmetric_power, s.exterior_power]:
        try:
            print(f(k).values())
        except Exception as e:
            print(type(e).__name__)
`), ["[3, 1, 0] [1, -1, 1] [2, 0, -1] [2, 0, -1]", ...Array(4).fill("TypeError")]);
});

test("tensor_product takes exact values only", () => {
  assert.deepEqual(sage(`
s = SymmetricGroup(3).character([2, 0, -1])
for v in [[1, oo, 1], [1, [2], 3], [s, s, s], [s, 2, 3], [I, 1, 1], [QuadraticField(5).gen(), 1, 1]]:
    try:
        print(s.tensor_product(v).values())
    except Exception as e:
        print(type(e).__name__)
`), Array(6).fill("GAPError"));
});
