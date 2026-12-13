// Magma rows: the parent of a product of permutations from two permutation groups (x*y, x/y, x^-1 products, (x, y), x^y).
import { test, assert, WALL, CLI } from "./_shared";

const run = (src: string): string => {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src + "\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.signal, null, "it must not run on");
  return r.stdout;
};

test("a product of permutations of two eq dihedral groups is Sym(n)'s, as Magma's (#3455)", () => {
  // (Magma 2.18-5: 24 for d/e, d*e^-1, d*e and (d, e) of two DihedralGroup(4)'s, which are eq;
  // the product of one group's elements stays in it; two subgroups of one group give Sym(4))
  const out = run([
    "D1 := DihedralGroup(4); D2 := DihedralGroup(4);",
    "d := D1.1; e := D2.1;",
    "print Order(Parent(d/e)), Order(Parent(d*e^-1)), Order(Parent(d*e)), Order(Parent((d,e))), Order(Parent(d^e));",
    "print Parent(d) eq Parent(e);",
    "print Order(Parent(d*d)), Order(Parent(d*D1.2)), Order(Parent(d/d)), Order(Parent((d,D1.2)));",
    "G := sub< Sym(4) | (1,2,3,4), (1,4)(2,3) >; H := sub<G|G.1>; K := sub<G|G.2>;",
    "print Order(Parent(H.1*K.1));",
    "S := Sym(4); T := Sym(4); s := S!(1,2); t := T!(1,2);",
    "print Order(Parent(s*t)), Order(Parent(d*t)), Order(Parent(t*d));",
    "E := DihedralGroup(3); F := DihedralGroup(3);",
    "print Order(Parent(E.1*F.1)), Order(Parent(E.1*Sym(3)!(1,2)));",
  ].join("\n"));
  assert.equal(out, "24 24 24 24 24\ntrue\n8 8 8 8\n24\n24 24 24\n6 6\n");
});

test("the parent of a product of two dihedral groups' permutations is a group of its own, not the first one", () => {
  // (Sym(4)'s, not D1; a product with a Sym(n)'s element stays in that Sym(n); two degrees are Magma's error)
  const out = run([
    "D1 := DihedralGroup(4); D2 := DihedralGroup(4); P := Parent(D1.1*D2.1);",
    "print P eq D1, #P, Type(P);",
    "S := Sym(4); print Parent(S!(1,2)*D1.1) eq S, Parent(D1.1*S!(1,2)) eq S;",
    "D5 := DihedralGroup(5); D4 := DihedralGroup(4); x := D5.1*D4.1;",
  ].join("\n"));
  assert.match(out, /^false 24 GrpPerm\ntrue true\n/, out);
  assert.match(out, /Arguments are not compatible/, out);
});

test("a product of DihedralGroup(3)'s and Alt(3)'s permutations is in a Sym(3) that can be iterated (#3455)", () => {
  // (as before #3455's change: DihedralGroup(3) is kept only with a group eq to it; of Alt(n) and DihedralGroup(n), a new Sym(n))
  const out = run([
    "D := DihedralGroup(3); A := Alt(3);",
    "print #[g : g in Parent(D.1*A.1)], #[g : g in Parent(A.1*D.1)];",
    "D4 := DihedralGroup(4); A4 := Alt(4);",
    "print #[g : g in Parent(D4.1*A4!(1,2,3))], #[g : g in Parent(A4!(1,2,3)*D4.1)], #[g : g in Parent(D4.1*DihedralGroup(4).1)];",
  ].join("\n"));
  assert.equal(out, "6 6\n24 24 24\n");
});
