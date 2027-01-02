// Explicit field presentations, towers and their spaces.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, assert, CLI, WALL } from "./_shared";

function run(input: string, ...options: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma", ...options], {
    input, encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("explicit and Conway generators, spaces and tower in one session (Magma 2.18-5)", () => {
  assert.equal(run(`P<x> := PolynomialRing(GF(3));
F<w> := ext<GF(3) | x^2 + 1>; F; w^2; #F;
K<z> := GF(9); z^4; MinimalPolynomial(z);
V := VectorSpace(K, 2); V; Dimension(V);
M := KMatrixSpace(GF(7), 2, 3); M; Dimension(M);
L<t> := GF(2, 4); t^15; PrimitiveElement(L) eq t;
E := ext<F | 2>; #E; Degree(E, GF(3));
`), `Finite field of size 3^2
2
9
2
x^2 + 2*x + 2
Full Vector space of degree 2 over GF(3^2)
2
Full KMatrixSpace of 2 by 3 matrices over GF(7)
6
1
true
81
4
`);
});

test("Optimize over a Conway field, RSpace over an explicit field (Magma 2.18-5); over an explicit field it is refused", () => {
  assert.equal(run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3) | x^2 + 1>;
E := ext<GF(9) | 2 : Optimize := false>; V := RSpace(F, 2);
print w^2, #E, Degree(E,GF(9)), Dimension(V), #V, (V.1)[1];
`), "2 81 2 2 81 1\n");
  // (Magma makes a field here that doesn't know F: its Degree(E, F) is an error)
  assert.match(run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3) | x^2 + 1>; E := ext<F | 2 : Optimize := false>;`).replace(/\s+/g, " "),
    /Optimize is not supported yet/);
});

test("subfields and relative degrees follow the chosen tower (Magma 2.18-5)", () => {
  assert.equal(run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3) | x^2 + 1>; K<z> := GF(9);
E := ext<F | 2>; IsSubfield(K, E);
Degree(E, K);
E3 := ext<F | 3>; Degree(E3, K);
E2 := ext<K | 2>; Degree(E2, F);
Degree(GF(81), F);
Degree(GF(81), K);
IsSubfield(F, E); Degree(E, F);
IsSubfield(GF(3), E);
`), `false

>> Degree(E, K);
         ^
Runtime error in 'Degree': Argument 2 is not a subfield of argument 1


>> E3 := ext<F | 3>; Degree(E3, K);
                           ^
Runtime error in 'Degree': Argument 2 is not a subfield of argument 1


>> E2 := ext<K | 2>; Degree(E2, F);
                           ^
Runtime error in 'Degree': Argument 2 is not a subfield of argument 1


>> Degree(GF(81), F);
         ^
Runtime error in 'Degree': Argument 2 is not a subfield of argument 1

2
true
2
true
`);
});

const towerFields = `P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3) | x^2 + 1>; K<z> := GF(9);
E := ext<F | 2>; u := E!w;
`;

test("tower elements use the chosen base in one session (Magma 2.18-5)", () => {
  assert.equal(run(towerFields + `IsSubfield(K, E);
z in E;
E!z;
u + z;
w in E;
u^2;
u + w eq 2*w;
`), `false

>> z in E;
     ^
Runtime error in 'in': Arguments have no covering structure


>> E!z;
    ^
Runtime error in '!': No embedding known into LHS field
LHS: FldFin
RHS: FldFinElt

>> u + z;
     ^
Runtime error in '+': Arguments are not compatible
Argument types given: FldFinElt, FldFinElt

true
2
true
`);
});

test("tower compatibility is symmetric and checked before promotion or sequence construction", () => {
  const ops = ["+", "-", "*", "/", "eq", "ne"];
  for (const [field, gen, other] of [["E", "u", "z"], ["E2", "b", "w"]]) {
    const out = run(towerFields + `E2<b> := ext<K | 2>;
${other} in ${field};
${field}!${other};
${ops.map(op => `${gen} ${op} ${other}; ${other} ${op} ${gen};`).join("\n")}
[${gen},${other}]; [${other},${gen}]; [${gen}] cat [${other}];
`).replace(/\s+/g, " ");
    assert.match(out, /Runtime error in 'in': Arguments have no covering structure/);
    assert.match(out, /Runtime error in '!': No embedding known into LHS field LHS: FldFin RHS: FldFinElt/);
    assert.deepEqual([...out.matchAll(/Runtime error in '([^']+)': Arguments are not compatible Argument types given: FldFinElt, FldFinElt/g)]
      .map(m => m[1]), ops.flatMap(op => [op, op]), out);
    assert.equal(out.match(/No valid universe containing all elements/g)?.length, 2, out);
    assert.match(out, /Runtime error in 'cat': Incompatible sequences/);
  }
});

test("the explicit root embeds consistently through successive tower steps", () => {
  assert.equal(run(towerFields + `T := ext<E | 2>;
<Parent(u) eq E, u^2 eq 2, F!u eq w, u in F, (u+w)-u eq w>;
<T!u eq T!w, T!u + w eq T!(u+w), Universe([u,w]) eq E, [E|w] eq [u]>;
E2<b> := ext<K | 2>; <z in E2, E2!z eq z, (b+z)-b eq z>;
`), "<true, true, true, true, true>\n<true, true, true, true>\n<true, true, true>\n");
});

test("tower images and relative invariants in one session (Magma 2.18-5)", () => {
  assert.equal(run(`P<x> := PolynomialRing(GF(2)); F<w> := ext<GF(2) | x^2+x+1>; E := ext<F | 2>; u := E!w;
Norm(u, F); Trace(u, F); MinimalPolynomial(u, F); Evaluate(MinimalPolynomial(u, F), w);
Norm(u); Trace(u);
P3<y> := PolynomialRing(GF(3)); G<v> := ext<GF(3) | y^2+2*y+2>; E3 := ext<G | 2>; t := E3!v;
Norm(t, G); Trace(t, G); MinimalPolynomial(t, G);
H<s> := ext<GF(3) | y^2+1>; E4 := ext<H | 3>; r := E4!s;
Norm(r, H); Trace(r, H); MinimalPolynomial(r, H);
`), `w^2
0
$.1 + w
0
w^2
0
v^2
v^5
$.1 + v^5
2*s
0
$.1 + 2*s
`);
});

test("with one argument, the minimal and characteristic polynomials are over the tower's base, as Norm and Trace (Magma 2.18-5)", () => {
  assert.equal(run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3)|x^2+1>; E := ext<F|2>; C := ext<F|3>; T := ext<E|2>;
MinimalPolynomial(E!w); CharacteristicPolynomial(E!w); CharacteristicPolynomial(C!w); MinimalPolynomial(E!1); CharacteristicPolynomial(E!0);
MinimalPolynomial(E!w, GF(3)); CharacteristicPolynomial(E!w, GF(3)); MinimalPolynomial(w); CharacteristicPolynomial(w+1);
MinimalPolynomial(E!(w+1)) eq MinimalPolynomial(E!(w+1), F), CharacteristicPolynomial(E!w) eq CharacteristicPolynomial(E!w, F);
Degree(MinimalPolynomial(T!w)), Degree(CharacteristicPolynomial(T!w)), Degree(MinimalPolynomial(T!w, F)), Degree(CharacteristicPolynomial(T!w, F));
G<g> := GF(4); H<h> := ext<G|2>; MinimalPolynomial(h); CharacteristicPolynomial(H!g); MinimalPolynomial(H!g, G);
`), `$.1 + 2*w
$.1^2 + w*$.1 + 2
$.1^3 + w
$.1 + 2
$.1^2
x^2 + 1
x^4 + 2*x^2 + 1
x^2 + 1
x^2 + x + 2
true true
1 2 1 4
$.1^4 + $.1 + 1
$.1^4 + $.1^2 + 1
$.1 + g
`);
});

test("every element of an explicit quadratic base has the same image for arithmetic and descent", () => {
  // Enumerate in the polynomial basis, including zero and nonprimitive roots.
  assert.equal(run(`procedure CheckTower(F, w, p)
    for d in [2,3] do
        E := ext<F | d>;
        for x in [F!i + j*w : i,j in [0..p-1]] do
            u := E!x;
            assert x in E and u in F and F!u eq x;
            assert u+x eq 2*u and x*u eq u*x;
            assert Evaluate(MinimalPolynomial(u,F),x) eq 0;
            assert Norm(u,F) eq x^d and Trace(u,F) eq d*x;
        end for;
        print p, d, #F;
    end for;
end procedure;
P<x> := PolynomialRing(GF(2)); F<w> := ext<GF(2) | x^2+x+1>; CheckTower(F,w,2);
P3<y> := PolynomialRing(GF(3)); G<v> := ext<GF(3) | y^2+2*y+2>; CheckTower(G,v,3);
H<s> := ext<GF(3) | y^2+1>; CheckTower(H,s,3);
P5<z> := PolynomialRing(GF(5)); B<h> := ext<GF(5) | z^2+2>; CheckTower(B,h,5);
`), `2 2 4
2 3 4
3 2 9
3 3 9
3 2 9
3 3 9
5 2 25
5 3 25
`);
});

test("relative invariants reject a different presentation, even for an embedded scalar", () => {
  const out = run(towerFields + `Norm(u,K); Trace(E!1,K); MinimalPolynomial(u,K);
`).replace(/\s+/g, " ");
  assert.deepEqual([...out.matchAll(/Runtime error in '([^']+)': Argument 2 is not a subfield of the parent of argument 1/g)]
    .map(m => m[1]), ["Norm", "Trace", "MinimalPolynomial"], out);
});

test("the generator Magma chooses over a field given by a polynomial is refused, and so is what shows it", () => {
  // Magma 2.18-5 has MinimalPolynomial(E.1, F) = $.1^2 + w + 2 here, and $.1^3 + $.1 + w + 2 for ext<F | 3>: no rule it documents
  const shows = ["E.1;", "Generator(E);", "PrimitiveElement(E);", "E<a> := ext<F | 2>;", "DefiningPolynomial(E);", "u;", "[u];", "Eltseq(u);", "E![1,1,0,0];", "{x : x in E};",
    "T := ext<E | 2>; T.1;", "T!w;", "ext<E | 1>.1;"];
  const out = run(towerFields + shows.join("\n")).replace(/\s+/g, " ");
  assert.equal(out.match(/the choice of generator for this field is not supported yet/g)?.length, shows.length, out);
});

test("nested extensions keep their ancestors through identity extensions and element parents", () => {
  assert.equal(run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3) | x^2 + 1>; K<z> := GF(9);
E := ext<F | 2>; T := ext<E | 2>; H := ext<F | 1>;
<IsSubfield(F,T), Degree(T,H), Degree(T,E), Degree(T,T), IsSubfield(K,T)>;
<IsSubfield(GF(81),T), IsSubfield(E,GF(3,8)), IsSubfield(F,GF(81)), IsSubfield(GF(2),T)>;
<Degree(Parent(E!w),F), IsSubfield(K,Parent(E!w)), IsSubfield(GF(3,2),GF(81)), Degree(GF(3,4),K)>;
`), "<true, 4, 2, 1, false>\n<false, false, false, false>\n<2, false, true, 2>\n");
});

test("an explicit root prints by powers where it is primitive, in fields of at most 2^20 elements (Magma 2.18-5)", () => {
  assert.equal(run(`Q<y> := PolynomialRing(GF(2)); H<h> := ext<GF(2) | y^3+y^2+1>; h^3; h+1; h^7;
H<h> := ext<GF(2) | y^4+y^3+y^2+y+1>; h^4; h+1; (h+1)^2;
P<x> := PolynomialRing(GF(3)); L<u> := ext<GF(3)|x^2+x+2>; u+1; u^4; 2*u; [u, 1, 2];
E := ext<L|2>; Degree(E,L); u+1;
f := y^21+y^2+1; H<h> := ext<GF(2) | f>; h^21; h+1;
P<x> := PolynomialRing(GF(1009)); L<u> := ext<GF(1009)|x^2+x+11>; u+1; L<u> := ext<GF(1009)|x^2-11>; u+1;
`), "h^3\nh^5\n1\nh^3 + h^2 + h + 1\nh + 1\nh^2 + 1\nu^7\n2\nu^5\n[ u, 1, 2 ]\n2\nu^7\nh^2 + 1\nh + 1\nu^510049\nu + 1\n");
});

test("ext< GF(p) | f > refuses what Magma 2.18-5 refuses, in its words", () => {
  const out = run(`P<x> := PolynomialRing(GF(3)); F := ext<GF(3) | 2*x^2+2>; F := ext<GF(3) | x^2-1>; F := ext<GF(5) | x^2+1>;`);
  assert.deepEqual(out.match(/Runtime error.*/g), ["Runtime error in ext< ... >: Argument 1 is not monic",
    "Runtime error in ext< ... >: Argument is not irreducible", "Runtime error in ext< ... >: Argument is not a polynomial over LHS"]);
});

test("explicit roots, their minimal polynomials and spaces in one session (Magma 2.18-5)", () => {
  assert.equal(run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3) | x^2+1>;
K<z> := GF(9); w; z; w+1; Order(w); DefiningPolynomial(F); MinimalPolynomial(w);
E := ext<F | 2>; Degree(E,F); Degree(E,E); Degree(E);
V := VectorSpace(GF(5),2); V; #V; Dimension(V); V eq KSpace(GF(5),2);
M := KMatrixSpace(F,2,2); M; Dimension(M); BaseRing(M) eq F;
Q<y> := PolynomialRing(GF(2)); H<h> := ext<GF(2) | y^3+y+1>;
#H; h^3; MinimalPolynomial(h); Order(h);
`), "w\nz\nw + 1\n4\nx^2 + 1\nx^2 + 1\n2\n1\n4\n" +
    "Full Vector space of degree 2 over GF(5)\n25\n2\ntrue\n" +
    "Full KMatrixSpace of 2 by 2 matrices over GF(3^2)\n4\ntrue\n8\nh^3\ny^3 + y + 1\n7\n");
});

test("explicit fields refuse ambiguous generators, incompatible fields and excessive shapes in words", () => {
  const out = run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3) | x^2+1>;
G := ext<GF(3) | x^2-1>;
G := ext<GF(5) | x^2+1>;
PrimitiveElement(F);
Index(F,w);
K := GF(9); K!w;
Degree(F, GF(2));
Degree(F, GF(27));
KMatrixSpace(F,10^9,0);
KMatrixSpace(F,10^6,10^6);
w^2;
`).replace(/\s+/g, " ");
  assert.match(out, /ext< ... >: Argument is not irreducible/);
  assert.match(out, /ext< ... >: Argument is not a polynomial over LHS/);
  for (const name of ["PrimitiveElement", "Index"]) {
    assert.ok(out.includes(`Runtime error in '${name}': the choice of generator for this field is not supported yet`), out);
  }
  assert.match(out, /No embedding known into LHS field LHS: FldFin RHS: FldFinElt/);
  assert.equal(out.match(/Argument 2 is not a subfield/g)?.length, 2, out);
  assert.equal(out.match(/A matrix of more than \d+ entries, rows or columns needs about/g)?.length, 2, out);
  assert.match(out, / 2 $/);
});

test("a named modulus cannot expose the private quadratic basis at the same size", () => {
  const out = run(`P<x> := PolynomialRing(GF(3163)); F<w> := ext<GF(3163) | x^2-2>;
w^2; K := GF(3163,2); K.1;
VectorSpace(K,3); KMatrixSpace(K,3,1);
`).replace(/\s+/g, " ");
  assert.match(out, /^2 .*the choice of generator for this field is not supported yet/);
  assert.ok(out.endsWith("Full Vector space of degree 3 over GF(3163^2) Full KMatrixSpace of 3 by 1 matrices over GF(3163^2) "), out);
});

test("the defining polynomial check is admitted by ff.work before construction", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ff-ext-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "limits.json");
  const check = (work: number) => {
    writeFileSync(file, JSON.stringify({ "ff.work": work }));
    return run("P<x> := PolynomialRing(GF(2));\nF<w> := ext<GF(2) | x^23+x^5+1>;\n#F; w^23;\n", "--limits", file);
  };
  // 5 passes of (23 + 2) products at 2 * 23^2. Arithmetic checked with Sage 10.10.
  assert.match(check(132249).replace(/\s+/g, " "), /by this polynomial is not supported yet \(work\)/);
  assert.equal(check(132250), "8388608\nw^5 + 1\n");
});

test("finite field presentations, spaces and comparisons in one session (Magma 2.18-5)", () => {
  // x^2 + 2*x + 2 is the Conway polynomial of GF(9), so its root is
  // Magma's PrimitiveElement(L), whether GF(9) was made before or not.
  // Keep the explicit refusal of the square matrix coercion. Pin the
  // embedding images and other lines,
  // including the operator positions when two comparisons share a line.
  assert.equal(run(`P<x> := PolynomialRing(GF(3)); L<u> := ext<GF(3)|x^2+2*x+2>;
PrimitiveElement(L);
K<z> := GF(9); PrimitiveElement(L);
F<w> := ext<GF(3)|x^2+1>; <F eq K,w in K>;
[w,w+1,2*w+1];
V := VectorSpace(F,2); V![w,w+1];
E,e := ext<F|2>; <#E,Degree(E,F),Degree(E),IsSubfield(F,E)>;
H,h := ext<F|1>; <H eq F,h(w) eq w,Parent(h(w)) eq F>;
M := KMatrixSpace(F,2,2); A := Matrix(F,2,2,[1,0,0,1]);
<Type(M),Type(Parent(A)),Parent(A) eq M>;
W := KSpace(GF(2),0); <Dimension(W),#W,Zero(W),Basis(W),W![] eq Zero(W)>;
e(w)^2;
e(F!1);
A in M;
M!A;
N := KMatrixSpace(F,2,3); N![1,0,0,0,1,0];
[w^2] eq [z^4]; [<w^2,1>] ne [<z^4,1>];
{*w^2*} eq {*z^4*};
[Matrix(F,1,1,[1])] eq [Matrix(K,1,1,[1])];
`), `u
u

>> F<w> := ext<GF(3)|x^2+1>; <F eq K,w in K>;
                                ^
Runtime error in 'eq': Arguments have no covering field

[ w, w + 1, 2*w + 1 ]
(    w w + 1)
<81, 2, 4, true>
<true, true, true>

>> <Type(M),Type(Parent(A)),Parent(A) eq M>;
                                      ^
Runtime error in 'eq': Bad argument types
Argument types given: AlgMat[FldFin], ModMatFld

<0, 1, Matrix with 1 row and 0 columns, [], true>
2
1
true
[1 0]
[0 1]
[1 0 0]
[0 1 0]

>> [w^2] eq [z^4]; [<w^2,1>] ne [<z^4,1>];
         ^
Runtime error in 'eq': Incompatible sequences


>> [w^2] eq [z^4]; [<w^2,1>] ne [<z^4,1>];
                             ^
Runtime error in 'ne': Incompatible sequences


>> {*w^2*} eq {*z^4*};
           ^
Runtime error in 'eq': Arguments 1 and 2 have incompatible universes


>> [Matrix(F,1,1,[1])] eq [Matrix(K,1,1,[1])];
                       ^
Runtime error in 'eq': Incompatible sequences

`);
});

test("different presentations cannot silently compare or embed by order alone", () => {
  const out = run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3)|x^2+1>; K<z> := GF(9);
K ne F; w in K; z in F; w eq z; w+z;
IsSubfield(F,K); Degree(K,F); Generator(F,K); Embed(F,K);
[F|] cat [K|]; [w,z]; w in {z};
[F|] eq [K|]; [w] ne [z,z]; [<1,w>] eq [<2,z>];
U:=Universe([<1,w>]); V:=Universe([<2,z>]);
[U|] eq [V|];
S:=[<w,1>] cat [<2,z>]; print Parent(S[1][2]) eq K, Parent(S[2][1]) eq F;
M := KMatrixSpace(F,2,2); A := Matrix(F,2,2,[1,0,0,1]);
M ne Parent(A); A in KMatrixSpace(K,2,2);
<F eq F, K eq GF(9), w in F, GF(3)!1 in F, M eq KMatrixSpace(F,2,2)>;
`).replace(/\s+/g, " ");
  assert.ok(out.includes("Runtime error in 'ne': Arguments have no covering field"), out);
  assert.ok(out.includes("Runtime error in 'ne': Bad argument types Argument types given: ModMatFld, AlgMat[FldFin]"), out);
  assert.equal(out.match(/membership between these field presentations is not supported yet/g)?.length, 4, out);
  for (const op of ["eq", "+"]) {
    assert.ok(out.includes(`Runtime error in '${op}': Arguments are not compatible Argument types given: FldFinElt, FldFinElt`), out);
  }
  for (const op of ["IsSubfield", "Degree", "Generator", "Embed", "[ ... ]"]) {
    const name = op === "[ ... ]" ? op : `'${op}'`;
    assert.ok(out.includes(`Runtime error in ${name}:`) && out.split(`Runtime error in ${name}:`)[1].split(">>")[0].includes(
      "between these field presentations is not supported yet"), out);
  }
  assert.equal(out.match(/Incompatible sequences/g)?.length, 5, out);
  assert.ok(out.includes(">> [U|] eq [V|]; ^ Runtime error in 'eq': Incompatible sequences true true "), out);
  assert.ok(out.endsWith("<true, true, true, true, true> "), out);
});

test("unsupported collection comparisons still refuse, even for equal prime-field entries", () => {
  const out = run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3)|x^2+1>; K<z> := GF(9);
[{w^2}] eq [{z^4}];
{*w^2*} meet {*z^4*};
[VectorSpace(F,2).1] eq [KSpace(K,2).1];
Matrix(F,1,1,[1]) eq Matrix(K,1,1,[1]);
Q<y> := PolynomialRing(F); R<t> := PolynomialRing(K);
y^2+1 eq t^2+1;
[w^2] eq [F!2]; [w] eq [w+1]; {*w,w*} eq {*w*};
`).replace(/\s+/g, " ");
  assert.equal(out.match(/Incompatible sequences/g)?.length, 2, out);
  assert.match(out, /a set operation between these field presentations is not supported yet/);
  assert.ok(out.includes("Runtime error in 'eq': Arguments are not compatible Argument types given: AlgMatElt[FldFin], AlgMatElt[FldFin]"), out);
  assert.ok(out.includes("comparison of polynomials over two finite fields"), out);
  assert.ok(out.endsWith("true false false "), out);
});

const polynomialFields = `P<x>:=PolynomialRing(GF(3)); F<w>:=ext<GF(3)|x^2+1>; K<z>:=GF(9);
Q<y>:=PolynomialRing(F); R<t>:=PolynomialRing(K);
`;

test("polynomial sequences reject incompatible coefficient fields at cat and cat:= (Magma 2.18-5)", () => {
  assert.equal(run(polynomialFields + `S:=[Q|]; S cat:= [t+z];
[y+w] cat [t+z];
#S;
S cat:= [y+w]; Parent(S[1]) eq Universe(S);
`), `
>> S:=[Q|]; S cat:= [t+z];
              ^
Runtime error in 'cat:=': Incompatible sequences


>> [y+w] cat [t+z];
         ^
Runtime error in 'cat': Incompatible sequences

0
true
`);
});

test("sequence universes retain coefficient fields through products, empty rows and updates", () => {
  const out = run(polynomialFields + `[y^2+1] eq [t^2+1];
[t] ne [y,y];
[Q|] lt [R|];
[<0,[y]>] eq [<1,[t]>];
A:=Universe([<1,y>]); B:=Universe([<1,t>]); [A|] eq [B|];
U:=[]; Append(~U,y); U cat:= [t];
M:=[Matrix(F,1,1,[1])]; M cat:= [Matrix(K,1,1,[1])];
V:=[KSpace(K,1).1]; V cat:= [VectorSpace(F,1).1];
[y+w,t+z];
[[y],[t]];
[<1,y>,<1,t>];
[Q|t+z];
Append(~U,t); Insert(~U,1,t); Include(~U,t);
<#U,#M,#V,U[1] eq y,[y] eq [y],#([<y,t>] cat [<y+w,t+z>])>;
`).replace(/\s+/g, " ");
  assert.deepEqual([...out.matchAll(/Runtime error in '([^']+)': Incompatible sequences/g)].map((m) => m[1]),
    ["eq", "ne", "lt", "eq", "eq", "cat:=", "cat:=", "cat:="], out);
  assert.equal(out.match(/a collection between these field presentations/g)?.length, 3, out);
  assert.match(out, /coercion between these field presentations/);
  for (const name of ["Append", "Insert"]) {
    assert.ok(out.includes(`Runtime error in '${name}': Cannot coerce element into the universe`), out);
  }
  assert.match(out, /Runtime error in 'Include': Cannot lift element into sequence/);
  assert.ok(out.endsWith("<1, 1, 1, true, true, 2> "), out);
});

test("sequence coercion shares the field work budget across a vector", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ff-vec-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "limits.json");
  writeFileSync(file, JSON.stringify({ "ff.work": 100000 }));
  // The image costs 192 once, then each of the 1500 entries costs 72.
  const out = run(`K<a> := GF(4); F := GF(16); V := VectorSpace(F,1500);
v := V![a : i in [1..1500]];
u := KSpace(F,2)![a,a]; u[2]^3;
`, "--limits", file).replace(/\s+/g, " ");
  assert.match(out, /coercion of elements of GF\(2\^2\) and GF\(2\^4\) is not supported yet/);
  assert.ok(out.endsWith("1 "), out);
});

test("explicit moduli respect the Python polynomial work budget under default limits", () => {
  const out = run(`P<x> := PolynomialRing(GF(2));
H := ext<GF(2)|x^83+x^2+1>;
F<a> := ext<GF(2)|x^3+x+1>; a^7;
`).replace(/\s+/g, " ");
  assert.match(out, /by this polynomial is not supported yet \(work\) 1 $/);
});

test("multisets keep nested counts and compare without enumeration (Magma 2.18-5)", () => {
  assert.equal(run(`F<a4>:=GF(4); K16<b>:=GF(16); A:={*a4*}; B:={*b^5,b^5*};
{*A*} eq {*B*};
{*{*a4*}*} eq {*{*a4,a4*}*};
{*a4,a4*} subset {*a4*};
V:=VectorSpace(Rationals(),2); S:={*V.1,V.2*};
S eq S;
S2:={*Sym(3),Sym(4)*};
S2 eq S2;
{*{*a4,a4*}*} eq {*B*};
{*V.1,V.2*} eq {*V.2,V.1*};
{*a4*} subset B;
`), "false\nfalse\nfalse\ntrue\ntrue\ntrue\ntrue\ntrue\n");
});

test("explicit Conway roots and collection universes stay distinct (Magma 2.18-5)", () => {
  assert.equal(run(`P<x>:=PolynomialRing(GF(3)); L<u>:=ext<GF(3)|x^2+2*x+2>; K9<z>:=GF(9);
u eq z;
u-z;
K9!u;
#{u,z};
F9<w>:=ext<GF(3)|x^2+1>;
[<1,w>] cat [<1,z>];
[VectorSpace(F9,1).1] cat [KSpace(K9,1).1];
[<1,[w]>] eq [<2,[z]>];
Basis(KSpace(F9,0)) eq Basis(KSpace(K9,0));
C:={w}; D:={z}; Exclude(~C,w); Exclude(~D,z);
C eq D;
`), `
>> u eq z;
     ^
Runtime error in 'eq': Arguments are not compatible
Argument types given: FldFinElt, FldFinElt


>> u-z;
    ^
Runtime error in '-': Arguments are not compatible
Argument types given: FldFinElt, FldFinElt


>> K9!u;
     ^
Runtime error in '!': No embedding known into LHS field
LHS: FldFin
RHS: FldFinElt

>> #{u,z};
    ^
Runtime error in { ... }: Cannot coerce argument 2 into the universe


>> [<1,w>] cat [<1,z>];
           ^
Runtime error in 'cat': Incompatible sequences


>> [VectorSpace(F9,1).1] cat [KSpace(K9,1).1];
                         ^
Runtime error in 'cat': Incompatible sequences


>> [<1,[w]>] eq [<2,[z]>];
             ^
Runtime error in 'eq': Incompatible sequences


>> Basis(KSpace(F9,0)) eq Basis(KSpace(K9,0));
                       ^
Runtime error in 'eq': Incompatible sequences


>> C eq D;
     ^
Runtime error in 'eq': Arguments 1 and 2 have incompatible universal sets

`);
});

test("presentation checks are symmetric and also cover updates and prime-valued entries", () => {
  const out = run(`P<x>:=PolynomialRing(GF(3)); K<z>:=GF(9); L<u>:=ext<GF(3)|x^2+2*x+2>;
z ne u; u+z; z*u; u/z; z lt u; u ge z; u^4 eq z^4;
L!z;
#{z,z,u};
A:=u; A+:=z;
[[], [u]] cat [[], [z]];
[<0,[]>,<1,[u]>] eq [<2,[]>,<3,[z]>];
C:={u}; D:={z}; Exclude(~C,u); Exclude(~D,z);
C subset D;
Y<t>:=PolynomialRing(L);
Evaluate(t+1,z);
A; u eq u; z eq z;
`).replace(/\s+/g, " ");
  for (const op of ["ne", "+", "*", "/", "lt", "ge", "eq"]) {
    assert.ok(out.includes(`Runtime error in '${op}': Arguments are not compatible Argument types given: FldFinElt, FldFinElt`), out);
  }
  assert.match(out, /No embedding known into LHS field LHS: FldFin RHS: FldFinElt/);
  assert.match(out, /Cannot coerce argument 3 into the universe/);
  assert.match(out, /Runtime error in 'cat': Incompatible sequences/);
  assert.match(out, /Runtime error in 'eq': Incompatible sequences/);
  assert.match(out, /Runtime error in 'subset': Arguments 1 and 2 have incompatible universal sets/);
  assert.match(out, /evaluation between these field presentations is not supported yet/);
  assert.ok(out.endsWith("u true true "), out);
});

test("rectangular matrix coercion charges every descent once, even overwritten triples", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ff-matrix-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "limits.json");
  const check = (work: number) => {
    writeFileSync(file, JSON.stringify({ "ff.work": work }));
    return run(`F<a>:=GF(4); G<b>:=GF(2,10); M:=KMatrixSpace(F,1,2);
Matrix(F,1,2,[<1,1,b^341>,<1,1,b^682>]);
Matrix(F,1,2,[<1,1,b^341>,<1,2,b^682>]);
M![[b^341,b^682]];
M![b^341,b^682];
`, "--limits", file);
  };
  const out = check(192191).replace(/\s+/g, " ");
  assert.equal(out.match(/coercion of elements of GF\(2\^10\) and GF\(2\^2\).*?bounded amount of work/g)?.length, 4, out);
  assert.equal(check(192192), "[a^2   0]\n[  a a^2]\n[  a a^2]\n[  a a^2]\n");
});

test("a sequence goes into a KMatrixSpace by Magma's rules: entries or rows, never triples (Magma 2.18-5)", () => {
  const out = run(`F<a>:=GF(4); M:=KMatrixSpace(F,1,2); L:=KMatrixSpace(F,3,1); N:=KMatrixSpace(F,2,3); K:=KMatrixSpace(GF(7),1,2);
M![[1,0],[0,1]]; KMatrixSpace(F,2,1)![[1],[0,1]]; M![[a],[a^2]]; M![[a,a^2]]; M![[[a],[a^2]]]; L![[1],[a],[0]]; K![1/2,3]; K![VectorSpace(GF(7),2)![1,2]]; K![1..2]; N![[1..3],[1..3]];
(KMatrixSpace(GF(16),1,2)![[a],[1]])[1][1]^3;
M![<1,1,a>]; M![<1,1,a>,<1,2,a>]; N![]; N![1..5]; N![[1,0,1]]; N![[1,0,1],[a,a]]; N![[1],[0],[1],[a],[a],[1]];
M![[a,a^2],[a,a^2]]; L![[1,a],[0,0],[0,0]]; K![1/2,1/7]; K![[1/2,1/7]]; K![["a","b"]]; K![true,false]; M![[GF(2,10).1,1]]; M![[[GF(2,10).1],[1]]];
`).replace(/\s+/g, " ");
  const short = (n: number, k: number) => `Runtime error in '!': Sequence argument length (${n}) should be ${k} to be coerced into a matrix or vector`;
  const entry = (i: number) => `Runtime error in '!': Cannot coerce sequence element ${i} into the coefficient ring`;
  const inRow = (j: number) => `Runtime error in '!': Cannot coerce element ${j} of sequence 1 into the coefficient ring`;
  assert.ok(out.startsWith("[ 1 a] [ 1] [ a] [ a a^2] [ a a^2] [ a a^2] [ 1] [ a] [ 0] [4 3] [1 2] [1 2] [ 1 0 1] [ 1 0 1] 1 "), out);
  assert.deepEqual(out.match(/Runtime error in '!': .*?(?:matrix or vector|coefficient ring|this matrix)/g), [
    short(1, 2), entry(1), short(0, 6), short(5, 6), short(1, 2),
    "Runtime error in '!': All sequences in sequence must have 3 elements for coercion into this matrix",
    entry(1), entry(1), entry(2), inRow(2), inRow(1), entry(1), inRow(1), inRow(1)]);
});

test("sub< F | ... > of a finite field: the subfields it knows, and no field chosen by its size alone (Magma 2.18-5)", () => {
  // The answers are Magma's.
  assert.equal(run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3)|x^2+1>; E := ext<F|2>; G<g> := GF(16);
S,i := sub<F|2>; S eq F, i(S.1); S := sub<F|1>; S; S := sub<F|F!2>; S;
S := sub<E|4>; S eq E; S := sub<E|1>; S;
S := sub<G|g^5>; S eq GF(4), DefiningPolynomial(S); S := sub<G|2>; S eq GF(4); S := sub<G|4>; S eq G; S := sub<G|G!0,G!1>; S;
`), `true w
Finite field of size 3
Finite field of size 3
true
Finite field of size 3
true $.1^2 + $.1 + 1
true
true
Finite field of size 2
`);
  // Magma's sub< E | 2 > equals F and has another generator, and sub< G | g + 1 > has the generator g + 1.
  const refused = ["#sub<E|2>", "#sub<ext<E|2>|4>", "#sub<ext<F|3>|3>", "#sub<ext<GF(3)|x^4+x+2>|2>", "#sub<F|w+1>", "#sub<E|E!w>",
    "#sub<G|g+1>", "#sub<G|g^10>", "#sub<G|g^5,g>"];
  const out = run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3)|x^2+1>; E := ext<F|2>; G<g> := GF(16);
${refused.map((c) => c + ";\n").join("")}`);
  assert.equal(out.match(/Runtime error: sub< \.\.\. > is not supported yet/g)?.length, refused.length, out);
  assert.doesNotMatch(out, /^\d+$/m);
});

test("GF(9) doesn't stand for a tower's field of 9 elements in cat, join, nested sequences or hom", () => {
  for (const [line, error] of [
    ["[F|] cat [GF(9)|];", "Runtime error in 'cat': Incompatible sequences"],
    ["{F|w} join {GF(9)|1};", "Runtime error in 'join'"],
    ["[[F|],[GF(9)|]];", "Runtime error in [ ... ]"],
    ["h := hom<GF(9)->F|w+1>;", "Runtime error"],
  ]) {
    const out = run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3)|x^2+1>;\n${line}\n`);
    assert.ok(out.includes(error), line + "\n" + out);
  }
});

test("a field made with ext<> is no part of the standard field of a multiple degree (Magma 2.18-5)", () => {
  // (each of these answered: w as z, the generator of GF(81), a silent Embed, a splitting field without F)
  const out = run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3) | x^2 + 2*x + 2>; K<z> := GF(9); H<b> := GF(81);
R<t> := PolynomialRing(F); RK<s> := PolynomialRing(K);
Generator(H, F);
DefiningPolynomial(H, F);
ChangeRing(R!w, K);
ChangeRing(R!2 + t, K);
ChangeRing(t - w, H);
ChangeRing(RK!z, F);
Roots(t - w, K);
Roots(t^2 - t, H);
Embed(F, H);
r, L := RootsInSplittingField(t^2 + t + w);
"--"; ChangeRing(R!0, H); ChangeRing(R!2 + t, GF(3)); ChangeRing(x + 1, F); Generator(F, GF(3)); Generator(H, K);
r, L := RootsInSplittingField((t - w)^2*(t - 1)); r; L eq F; Embed(F, F); Embed(K, H); IsSubfield(F, H);
r, L := RootsInSplittingField(s^2 + s + z); #r; IsSubfield(K, L);
`);
  const [errors, values] = out.split("--\n");
  assert.deepEqual(errors.replace(/\n(?=\S)/g, "\n").match(/Runtime error in .*(\n\S.*)?/g)?.map((e) => e.replace(/\s+/g, " ")), [
    "Runtime error in 'Generator': Argument 2 is not a subfield of argument 1",
    "Runtime error in 'DefiningPolynomial': Argument 2 is not a subfield of argument 1",
    "Runtime error in 'ChangeRing': Polynomial is not coercible",
    "Runtime error in 'ChangeRing': Polynomial is not coercible",
    "Runtime error in 'ChangeRing': Polynomial is not coercible",
    "Runtime error in 'ChangeRing': Polynomial is not coercible",
    "Runtime error in 'Roots': Argument 1 cannot be coerced to be over argument 2",
    "Runtime error in 'Roots': Argument 1 cannot be coerced to be over argument 2",
    "Runtime error in 'Embed': Embed between these field presentations is not supported yet",
    "Runtime error in 'RootsInSplittingField': RootsInSplittingField in an extension of a field made with ext<> is not supported yet",
  ]);
  assert.equal(values, "0\nx + 2\nt + 1\nw\nb\n[ <1, 1>, <w, 2> ]\ntrue\nfalse\n2\ntrue\n");
});

test("an element of Integers(m) goes into a finite field of characteristic p where p divides m (Magma 2.18-5)", () => {
  const src = `a := Integers(105)!27; GF(5)!a, GF(7)!a, GF(25)!a; Parent(GF(25)!a);
GF(5)!(Integers(5)!2), GF(2)!(Integers(6)!5);
GF(11)!a;
`;
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.match(r.stdout, /^2 6 2\nFinite field of size 5\^2\n2 1\n/);
  assert.match(r.stdout, /GF\(11\)!a;\n +\^\nRuntime error in '!': Illegal coercion\n/);
});
