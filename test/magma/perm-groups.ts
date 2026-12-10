// Magma rows: permutation groups (sub< G | L > and PermutationGroup< n | L >).
import { test, assert, WALL, CLI } from "./_shared";

function run(src: string): string {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.signal, null, r.stdout.slice(-400) + r.stderr.slice(-400));
  return r.stdout.replace(/\s+/g, " ").trim();
}

test("sub< G | S > and PermutationGroup< n | S > take a set or sequence of elements as its elements (Handbook H56E14)", () => {
  const out = run([
    "S8 := Sym(8);",
    "gens := { S8 | (1,2,3,4,5,6,7), (2,4,3,7,5,6), (1,8)(2,7)(3,4)(5,6) };",
    "PGL27 := sub< S8 | gens >;",
    "print #PGL27, Ngens(PGL27);",
    "print #sub< S8 | [(1,2,3), (1,2)] >;",
    "print #sub< S8 | {@ S8 | (1,2), (1,2,3) @} >;",
    "print #sub< S8 | {(1,2)}, (1,2,3,4,5,6,7,8) >;",
    "print #sub< S8 | [2,1,3,4,5,6,7,8], {S8 | (1,2,3)} >;",
    "print #sub< S8 | [S8|] >, #sub< S8 | {S8|} >;",
    "print #PermutationGroup< 4 | {(1,2,3,4)} >, #PermutationGroup< 4 | [Sym(4) | (1,2), (1,2,3,4)] >;",
    '"continued";',
  ].join("\n") + "\n");
  assert.equal(out, "336 3 6 6 40320 6 1 1 4 24 continued", out);
});

test("an element of a generator set not in G is Magma's Can not build a generator, as a bare one is", () => {
  const out = run("A := Alt(8);\nH := sub< A | { Sym(8) | (1,2,3), (1,2) } >;\n");
  assert.ok(out.includes("Can not build a generator from the arguments given"), out);
  const deg = run("H := PermutationGroup< 4 | { Sym(5) | (1,2) } >;\n");
  assert.ok(deg.includes("Could not find a covering group"), deg);
});

test("a generator set takes each permutation once, and an emptied sequence of permutations is no generator (PR #8499 review)", () => {
  const out = run([
    "G := Sym(4);",
    "H := sub< G | {(1,2,3), (2,3,1)} >; print #H, Ngens(H);",
    "H := PermutationGroup< 4 | {(1,2,3), (2,3,1)} >; print #H, Ngens(H);",
    "S := Remove([G!(1,2)], 1);",
    "print #sub< G | S >, #PermutationGroup< 4 | S >;",
    "print #sub< DihedralGroup(4) | {(1,2,3,4), (2,3,4,1)} >;",
    '"continued";',
  ].join("\n") + "\n");
  assert.equal(out, "3 1 3 1 1 1 4 continued", out);
});
