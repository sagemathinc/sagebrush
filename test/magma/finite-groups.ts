// Small permutation groups. Check the groups through their invariants, independent of generator choices.
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

function run(input: string): string {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: input + "\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("finite permutation groups reproduce the Magma 2.18-5 session", () => {
  const out = run([
    "G := SymmetricGroup(4);",
    "S := SylowSubgroup(G, 2); #S;",
    "IsAbelian(G); IsSolvable(G); Order(Center(G));",
    "N := Normalizer(G, sub<G | G!(1,2,3)>); #N;",
    "D := DirectProduct(CyclicGroup(2), CyclicGroup(3)); #D;",
    "#NormalSubgroups(G);",
  ].join("\n"));
  assert.equal(out, "8\nfalse\ntrue\n1\n6\n6\n4\n");
});

test("Sylow subgroups, normalizers, centers and subgroup counts agree with enumeration in Sage mode", () => {
  const out = run([
    "G := Sym(3); H := SylowSubgroup(G,3);",
    "print Order(G), #H, #Normalizer(G,H), #SylowSubgroup(G,2), #NormalSubgroups(G), #Subgroups(G);",
    "A := Alt(4); K := SylowSubgroup(A,2); R := NormalSubgroups(A);",
    "print #K, #Normalizer(A,K), #R, #Subgroups(A);",
    "D := DihedralGroup(4); print #Center(D), #NormalSubgroups(D), #Subgroups(D);",
    "T := Sym(1); print #Center(T), #NormalSubgroups(T), #Subgroups(T);",
    "P := DirectProduct(Sym(3),CyclicGroup(2));",
    "print #P, IsAbelian(P), #Center(P), #NormalSubgroups(P), #Subgroups(P);",
    "Q := DirectProduct(CyclicGroup(2),CyclicGroup(2));",
    "print #Q, IsAbelian(Q), #NormalSubgroups(Q), IsSolvable(Alt(5));",
  ].join("\n"));
  assert.equal(out, "6 3 6 2 3 4\n4 12 3 5\n2 6 8\n1 1 1\n12 false 2 7 10\n4 true 5 false\n");
});

test("subgroup searches refuse oversized tables and unmodelled cases in words and the session continues", () => {
  const out = run([
    "#NormalSubgroups(Sym(10));", "#Subgroups(Sym(10));",
    "SylowSubgroup(Sym(4),4);",
    "Normalizer(Alt(4),sub<Sym(4) | (1,2)>);",
    "R := NormalSubgroups(Sym(4)); R[1]; #R;",
  ].join("\n")).replace(/\s+/g, " ").trim();
  assert.equal(out.match(/This computation is larger than Sagebrush allows|Not enough memory for this computation/g)?.length, 2, out);
  assert.match(out, /SylowSubgroup for a nonprime is not supported yet/);
  assert.match(out, /Normalizer outside the ambient group is not supported yet/);
  assert.match(out, /subgroup records beyond the sequence count is not supported yet 4$/);
});

test("the subgroup search admits its growing set of conjugates against the collection allowance", () => {
  // Sym(3) has 6 elements on 3 points, 36 products and 6 subgroups of up to 6 elements each.
  const py = [
    "import _magma as m",
    "G = m.Sym(3)",
    "for m._COLLECT_MAX in [90, 89]:",
    "    for f in [m.NormalSubgroups, m.Subgroups]:",
    "        try:",
    "            print(len(f(G)))",
    "        except m.MagmaError as e:",
    "            print('needs about' in str(e))",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "3\n4\nTrue\nTrue\n");
});

test("subgroup counts cannot leak placeholder identities through hashing or nested equality", () => {
  const out = run([
    "G := Sym(1); R := Subgroups(G); N := NormalSubgroups(G);",
    "print Type(R), #R, #N;",
    "#{R[1],Subgroups(G)[1]};",
    "#{N,NormalSubgroups(G)};",
    "[R] eq [R];",
    "[N] eq [N];",
    "[[R]] eq [[R]];",
    "[<N>] eq [<N>];",
    "#Seqset(N);",
    "print #R, #N;",
  ].join("\n")).replace(/\s+/g, " ").trim();
  assert.match(out, /^SeqEnum 1 1 /);
  assert.equal(out.match(/subgroup records beyond the sequence count is not supported yet/g)?.length, 7, out);
  assert.match(out, /1 1$/);
});

test("a refused permutation group comparison cannot report equal products as unequal", () => {
  // The two transpositions generate Sym(3). Different generators force
  // a membership check whose first orbit alone needs 12000^2 images.
  const out = run([
    "G := Sym(3); H := sub<G | (1,2),(2,3)>; C := CyclicGroup(12000);",
    "D := DirectProduct(C,G); F := DirectProduct(C,H);",
    "print G eq H, #D, #F;",
    "[D] eq [F];",
    "D in [F];",
    "[<F>] eq [<D>];",
    "print [G] eq [H], [G] eq [Alt(3)];",
  ].join("\n")).replace(/\s+/g, " ").trim();
  assert.match(out, /^true 72000 72000 /);
  assert.equal(out.match(/This computation is larger than Sagebrush allows|Not enough memory for this computation/g)?.length, 3, out);
  assert.match(out, /true false$/);
});
