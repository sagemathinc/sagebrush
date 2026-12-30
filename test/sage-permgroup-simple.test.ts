import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// is_simple of a perfect group given by generators: decided by one element of each class of prime order.
const CLI = __dirname + "/../src/cli.js";

test("is_simple: perfect groups that are no named group, simple or not", () => {
  const r = spawnSync(process.execPath, [CLI, "--sage"], { encoding: "utf8", timeout: 120000, input: [
    "V = [(a, b) for a in range(5) for b in range(5) if (a, b) != (0, 0)]",
    "act = lambda m: [V.index(((a*m[0] + b*m[2]) % 5, (a*m[1] + b*m[3]) % 5)) + 1 for a, b in V]",
    "G = [PermutationGroup(g) for g in (['(1,2,3)', '(3,6,4)', '(1,4,2,3,5)'], ['(1,2,3,4,5,6,7)', '(2,3)(4,7)'], ['(1,2,3,4,5,6,7,8,9,10,11)', '(3,7,11,8)(4,10,5,6)'], MathieuGroup(24).gens(), ['(1,2,3,4,5,6,7)(8,9,10,11,12,13,14)', '(5,6,7)(12,13,14)'])]",
    // (not simple: Alt(5) x Alt(5), 2^4 : Alt(5), and SL(2, 5), whose one proper normal subgroup has two elements)
    "H = [PermutationGroup(g) for g in (['(1,2,3,4,5)', '(3,4,5)', '(6,7,8,9,10)', '(8,9,10)'], ['(1,2)(3,4)', '(1,3,5,7,9)(2,4,6,8,10)', '(5,7,9)(6,8,10)'], [act((1, 1, 0, 1)), act((1, 0, 1, 1))])]",
    "print([g.order() for g in G + H])", "print([g.is_perfect() for g in H], [g.is_simple() for g in G], [g.is_simple() for g in H])",
    "S = PermutationGroup([[2,3,1,4,5,6],[1,2,6,3,5,4]]); print(S.order(), S.is_simple(), S.is_simple())",
  ].join("\n") + "\n" });
  assert.equal(r.stdout, "[360, 168, 7920, 244823040, 2520, 3600, 960, 120]\n[True, True, True] [True, True, True, True, True] [False, False, False]\n60 True True\n", r.stderr);
});

test("is_simple: the named groups, also the small ones that aren't simple", () => {
  const r = spawnSync(process.execPath, [CLI, "--sage"], { encoding: "utf8", timeout: 120000, input: [
    // (each also by its generators alone, which don't know the name)
    "both = lambda Gs: print([G.is_simple() for G in Gs], [PermutationGroup(G.gens()).is_simple() for G in Gs])",
    "both([PSL(2,2), PSL(2,3), PSL(2,4), PSL(2,5), PSL(2,7), PSL(2,8), PSL(2,9), PSL(3,2), PSL(3,3)])",
    "both([PGL(2,2), PGL(2,3), PGL(2,4), PGL(2,5), PGL(2,8), PGL(2,9), PGL(3,3)])",
    "both([AlternatingGroup(n) for n in (3, 4, 5, 6, 7)])", "both([CyclicPermutationGroup(n) for n in (2, 4, 6, 7, 9, 15)])",
    "both([SymmetricGroup(n) for n in (2, 3, 4, 5, 6)])", "both([MathieuGroup(n) for n in (9, 10, 11, 12, 21, 22)])",
    "print([G.is_simple() for G in (AlternatingGroup(1), AlternatingGroup(2), CyclicPermutationGroup(1), SymmetricGroup(1))])",
  ].join("\n") + "\n" });
  const F = false, T = true, want = [[F, F, T, T, T, T, T, T, T], [F, F, T, F, T, F, T], [T, F, T, T, T], [T, F, F, T, F, F], [T, F, F, F, F], [F, F, T, T, T, T]];
  const show = (a: boolean[]) => "[" + a.map(x => x ? "True" : "False").join(", ") + "]";
  assert.equal(r.stdout, want.map(a => show(a) + " " + show(a) + "\n").join("") + show([F, F, F, F]) + "\n", r.stderr);
});

test("IsSimple in Magma mode: the small named groups that aren't simple", () => {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { encoding: "utf8", timeout: 120000,
    input: "[ IsSimple(Alt(n)) : n in [3..6] ]; [ IsSimple(CyclicGroup(n)) : n in [1,2,4,6,7,9] ]; [ IsSimple(Sym(n)) : n in [1..5] ];\n" });
  assert.equal(r.stdout.replace(/\s+/g, " ").trim(), "[ true, false, true, true ] [ false, true, false, false, true, false ] [ false, true, false, false, false ]", r.stderr);
});

test("is_simple: a perfect group with a long list of classes, whose elements of prime order show a normal subgroup", () => {
  // (Alt(5) wr Alt(5) on 25 points, of order 60^6)
  const r = spawnSync(process.execPath, [CLI, "--sage"], { encoding: "utf8", timeout: 60000, input:
    "G = PermutationGroup(['(1,2,3,4,5)', '(1,2,3)', '(1,6,11,16,21)(2,7,12,17,22)(3,8,13,18,23)(4,9,14,19,24)(5,10,15,20,25)', '(1,6,11)(2,7,12)(3,8,13)(4,9,14)(5,10,15)'])\n" +
    "print(G.order() == 60^6, G.is_perfect(), G.is_simple())\n" });
  assert.equal(r.stdout, "True True False\n", r.stderr);
});
