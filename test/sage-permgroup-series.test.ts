import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Sylow subgroups, series and special normal subgroups of permutation groups (engine/group's sylow.rs and series.rs,
// which their own tests check against lists of all elements), as Sage mode and Magma mode give them.
const CLI = __dirname + "/../src/cli.js";
function run(mode: string, lines: string[]): string {
  const r = spawnSync(process.execPath, [CLI, mode], { encoding: "utf8", timeout: 60000, input: lines.join("\n") + "\n" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout + r.stderr;
}

test("Sylow subgroups: a subgroup of the right order for every prime, and refusals in words", () => {
  assert.equal(run("--sage", [
    "def right(G):",
    "    n = G.order()",
    "    return all(P.is_subgroup(G) and P.order() == p^valuation(n, p) for p in (2, 3, 5, 7, 11, 13) for P in [G.sylow_subgroup(p)])",
    "",
    "print([right(G) for G in (SymmetricGroup(12), AlternatingGroup(9), MathieuGroup(12), MathieuGroup(24), PSL(2, 11), PGL(2, 7), DihedralGroup(60), PermutationGroup([(1,2,3), [(1,4,7), (2,5,8), (3,6,9)], [(10,11,12,13,14)], [(12,13,14)]]), PermutationGroup([]))])",
    "print([valuation(SymmetricGroup(32).sylow_subgroup(p).order(), p) for p in (2, 3, 5, 31)])",
    // (by letters: the subgroup acts on the same points)
    "G = PermutationGroup([[('a', 'b', 'c')], [('a', 'b')]]); P = G.sylow_subgroup(3); print(P.order(), P.domain() == G.domain())",
    "for p in (4, 1, 0, -2, 1/2):",
    "    try: SymmetricGroup(4).sylow_subgroup(p)",
    "    except ValueError as e: print(e)",
    "",
  ]), "[True, True, True, True, True, True, True, True, True]\n[31, 14, 7, 1]\n3 True\n" + ["4", "1", "0", "-2", "1/2"].map((p) => `p (=${p}) must be a prime number\n`).join(""));
});

test("the largest normal subgroups of a kind agree with the list of all normal subgroups", () => {
  assert.equal(run("--sage", [
    "import random",
    "random.seed(int(5))",
    "S = {n: SymmetricGroup(n) for n in (5, 6, 7, 8)}",
    "def some(n):",
    "    return S[n].subgroup([S[n].random_element()^random.choice([1, 2, 3]) for _ in range(2)])",
    "Gs = [SymmetricGroup(4), DihedralGroup(8), DihedralGroup(12), QuaternionGroup(), CyclicPermutationGroup(24), AlternatingGroup(5), SymmetricGroup(6)]",
    "Gs += [PermutationGroup([[(1,2,3)], [(1,2)], [(4,5,6,7)], [(4,6)]]), PermutationGroup([[(1,2,3)], [(2,3,4)], [(5,6,7,8,9)], [(6,9), (7,8)]])]",
    "while len(Gs) < 20:",
    "    H = some(random.choice([5, 6, 7, 8]))",
    "    if 1 < H.order() < 200: Gs.append(H)",
    "",
    "def greatest(Ns, good): return max(N.order() for N in Ns if good(N))",
    "bad = 0",
    "for G in Gs:",
    "    Ns = G.normal_subgroups()",
    "    bad += G.fitting_subgroup().order() != greatest(Ns, lambda N: N.is_nilpotent())",
    "    bad += G.solvable_radical().order() != greatest(Ns, lambda N: N.is_solvable())",
    "    M = [N for N in Ns if N.order() > 1 and not any(1 < K.order() < N.order() and K.is_subgroup(N) for K in Ns)]",
    "    bad += sorted(N.order() for N in M) != [N.order() for N in G.minimal_normal_subgroups()]",
    "    c = [H for H in G.composition_series()]",
    "    bad += c[0].order() != G.order() or c[-1].order() != 1 or not all(b.is_normal(a) and G.subgroup(a.gens()).order() == a.order() for a, b in zip(c, c[1:]))",
    "    if G.order() <= 72:",
    // (as sets of elements: a subgroup is maximal when no larger one but G contains it)
    "        E = [set(K) for K in G.subgroups()]",
    "        both = set(G)",
    "        for K in E:",
    "            if len(K) < G.order() and not any(len(K) < len(L) < G.order() and K < L for L in E): both &= K",
    "        bad += G.frattini_subgroup().order() != len(both)",
    "print(len(Gs), bad)",
  ]), "20 0\n");
});

test("series, and the words that go with them", () => {
  assert.equal(run("--sage", [
    "o = lambda s: [H.order() for H in s]",
    "print(o(SymmetricGroup(4).composition_series()), o(MathieuGroup(24).composition_series()), o(PGL(2, 5).composition_series()))",
    "print(o(DihedralGroup(8).upper_central_series()), o(DihedralGroup(8).lower_central_series()), o(DihedralGroup(6).upper_central_series()))",
    "print([(G.is_nilpotent(), G.is_supersolvable(), G.is_pgroup(), G.is_elementary_abelian()) for G in (DihedralGroup(8), DihedralGroup(6), AlternatingGroup(4), KleinFourGroup(), AlternatingGroup(5), PermutationGroup([]))])",
    "print(SymmetricGroup(4).socle().order(), PermutationGroup([[(1,2,3,4,5)], [(1,2,3)], [(6,7,8,9,10)], [(6,7,8)], [(11,12)]]).socle().order())",
  ]), "[24, 12, 4, 2, 1] [244823040, 1] [120, 60, 1]\n[16, 4, 2, 1] [16, 4, 2, 1] [2, 1]\n"
    + "[(True, True, True, False), (False, True, False, False), (False, False, False, False), (True, True, True, True), (False, False, False, False), (True, True, True, True)]\n4 7200\n");
});

test("Magma mode: Sylow subgroups, normalizers and centers of groups whose multiplication table doesn't fit", () => {
  assert.equal(run("--magma", [
    "G := Sym(9); P := SylowSubgroup(G, 3); #P, #Normalizer(G, P); #SylowSubgroup(G, 2), #SylowSubgroup(G, 11);",
    "pCore(Sym(4), 4);", "[ #H : H in ChiefSeries(WreathProduct(Alt(5), Sym(2))) ];", "M := Sym(20); Q := SylowSubgroup(M, 19); #Q, #Normalizer(M, Q); #Center(M);",
    "#Center(WreathProduct(CyclicGroup(2), Alt(8)));",
  ]).replace(/\s+/g, " ").trim(), "81 324 128 1 >> pCore(Sym(4), 4); ^ Runtime error in 'pCore': Argument 2 must be a prime number, not 4 [ 7200, 3600, 1 ] 19 342 1 2");
});
