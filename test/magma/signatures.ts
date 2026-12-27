// Magma rows: signatures Magma has and Sagebrush doesn't yet, refused in words.
import { test, assert, WALL, CLI } from "./_shared";

test("signatures Magma has and Sagebrush doesn't yet are refused in words, not Bad argument types (Magma Handbook worked examples)", () => {
  const { spawnSync } = require("node:child_process");
  const cases: [string, RegExp][] = [
    ['ModularSymbols("37B");', /ModularSymbols of a label \(a string\) is not supported\s+yet/],
    ['ModularSymbols("37B", 1);', /ModularSymbols of a label \(a string\) is not supported\s+yet/],
    ['CyclicGroup(GrpAb, 4);', /CyclicGroup of the category GrpAb is not supported yet/],
    ['CyclicGroup(GrpPC, 4);', /CyclicGroup of the category GrpPC is not supported yet/],
    ['AbelianGroup(GrpPC, [2, 3]);', /AbelianGroup of the category GrpPC is not supported yet/],
    ['AbelianGroup(GrpFP, [2, 3]);', /AbelianGroup of the category GrpFP is not supported yet/],
    ['AbelianGroup(GrpGPC, [2, 3]);', /AbelianGroup of the category GrpGPC is not supported yet/],
    ['SymmetricGroup(GrpFP, 7);', /SymmetricGroup of the category GrpFP is not supported yet/],
    ['Sym(GrpFP, 7);', /Sym of the category GrpFP is not supported yet/],
    ['Alt(GrpFP, 5);', /Alt of the category GrpFP is not supported yet/],
    ['Newforms("11A");', /Newforms of a label \(a string\) is not supported yet/],
    ['P<x, y> := PolynomialRing(Rationals(), 2, "glex");', /PolynomialRing with weights, an explicit order or an invalid rank is not supported yet/],
    ['P<x> := PolynomialRing(Rationals(), 1, "grevlex");', /PolynomialRing with weights, an explicit order or an invalid rank is not supported yet/],
    ['P<u, v> := PolynomialRing(Integers(8), 2, "grevlex");', /PolynomialRing with weights, an explicit order or an invalid rank is not supported yet/],
    ['P<x, y> := PolynomialRing(RealField(), 2, "grevlex");', /PolynomialRing with weights, an explicit order or an invalid rank is not supported yet/],
    ['O := MaximalOrder(QuadraticField(5)); P<x, y> := PolynomialRing(O, 2, "grevlex");', /PolynomialRing with weights, an explicit order or an invalid rank is not supported yet/],
    ['S := Sym({ "a", "b" });', /Sym of a SetEnum\S* is not supported yet/],
    ['V := VectorSpace(GF(4), GF(2));', /VectorSpace of a .* is not supported yet/],
    ['K := QuadraticField(5); O := MaximalOrder(K); I := 2*O;', /ideals of an order \(n \* O\) are not supported yet/],
    ['BaseField(ModularSymbols(11));', /BaseField of a space of modular symbols is not supported yet/],
    ['VectorSpace(ModularSymbols(11));', /VectorSpace of a .* is not supported yet/],
  ];
  for (const [src, said] of cases) {
    const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src + '\nprint "AFTER";\n', encoding: "utf8", timeout: WALL(60000) });
    assert.equal(r.status, 0, src + r.stderr);
    assert.match(r.stdout.replace(/\s+/g, " "), said, src + "\n" + r.stdout);  // (Magma wraps its messages at 80 columns)
    assert.doesNotMatch(r.stdout, /Bad argument types/, src);
    assert.match(r.stdout, /AFTER\n$/, src);
  }
});

test("AbelianGroup refuses an empty sequence whose universe isn't the integers, as Magma 2.18-5", () => {
  const { spawnSync } = require("node:child_process");
  const src = `AbelianGroup(GrpPerm, [Rationals()|]);
AbelianGroup(GrpAb, [GF(5)|]);
AbelianGroup([GF(5)|]);
Q := [1/2]; Remove(~Q, 1); AbelianGroup(GrpPerm, Q);
T := [GF(5)!1]; Remove(~T, 1); AbelianGroup(GrpFP, T);
S := ["a"]; Remove(~S, 1); AbelianGroup(GrpPerm, S);
`;
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.match(/Runtime error in 'AbelianGroup': Bad argument types/g)?.length, 6, r.stdout);
  assert.doesNotMatch(r.stdout, /Order|order/, r.stdout);
});
