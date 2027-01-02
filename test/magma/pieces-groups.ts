import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function session(input: string): string {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("centralizers agree with elementwise commutation", () => {
  const input = `
G := Sym(4); x := G!(1,2);
C := Centralizer(G,x);
assert #C eq 4 and forall{g : g in G | (g in C) eq (g*x eq x*g)};
H := sub<G | (1,2),(3,4)>;
K := Centralizer(G,H);
assert #K eq 4 and forall{g : g in G | (g in K) eq (forall{h : h in H | g*h eq h*g})};
assert Centralizer(G,G) eq Center(G);
assert Centralizer(G,G!1) eq G and Centralizer(G,sub<G|>) eq G;
D := DihedralGroup(5); assert #Centralizer(D,D.1) eq 5 and #Centralizer(D,D.2) eq 2;
print "checked";
`;
  assert.equal(session(input), "checked\n");
});

test("special and extraspecial groups distinguish a product from each factor", () => {
  const input = `
D := DihedralGroup(4);
assert IsSpecial(D) and IsExtraSpecial(D);
U := sub<Sym(9) | (1,4,7)(2,5,8)(3,6,9), (4,5,6)(7,9,8)>;
assert #U eq 27 and IsSpecial(U) and IsExtraSpecial(U);
P := DirectProduct(D,D);
assert IsSpecial(P) and not IsExtraSpecial(P);
R := DirectProduct(D,CyclicGroup(2));
assert not IsSpecial(R) and not IsExtraSpecial(R);
T := DihedralGroup(8);
assert not IsSpecial(T) and not IsExtraSpecial(T);
print "checked";
`;
  assert.equal(session(input), "checked\n");
});

test("sharp transitivity needs both transitivity and the right order", () => {
  const input = `
assert IsSharplyTransitive(CyclicGroup(7),1);
assert not IsSharplyTransitive(DihedralGroup(5),1);
assert IsSharplyTransitive(Sym(4),3) and IsSharplyTransitive(Sym(4),4);
assert not IsSharplyTransitive(Sym(4),2);
assert IsSharplyTransitive(Alt(4),2);
H := sub<Sym(4) | (1,2),(3,4)>;
assert #H eq 4 and not IsSharplyTransitive(H,1);
print "checked";
`;
  assert.equal(session(input), "checked\n");
});

test("unconfirmed permutation group calls do not enter a catch clause", () => {
  const input = `
b := 0;
try C := Centralizer(Alt(4),Sym(4)!(1,2)); catch e b := 1; end try;
try C := Centralizer(Sym(4),Sym(3)); catch e b := 2; end try;
try u := IsSpecial(CyclicGroup(3)); catch e b := 3; end try;
try u := IsExtraSpecial(1); catch e b := 4; end try;
try u := IsSharplyTransitive(Sym(4),0); catch e b := 5; end try;
try u := IsSharplyTransitive(Sym(4),5); catch e b := 6; end try;
print b;
`;
  const out = session(input);
  assert.equal(out.match(/not supported yet/g)?.length, 6, out);
  assert.match(out, /\n0\n$/);
});
