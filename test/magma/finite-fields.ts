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

test("explicit roots retain their coordinates and minimal polynomial (arithmetic checked with Sage 10.10)", () => {
  assert.equal(run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3) | 2*x^2+2>;
K<z> := GF(9); w; z; w+1; Order(w); DefiningPolynomial(F); MinimalPolynomial(w);
E := ext<F | 2>; Degree(E,F); Degree(E,E); Degree(E);
V := VectorSpace(GF(5),2); V; #V; Dimension(V); V eq KSpace(GF(5),2);
M := KMatrixSpace(F,2,2); M; Dimension(M); BaseRing(M) eq F;
Q<y> := PolynomialRing(GF(2)); H<h> := ext<GF(2) | y^3+y+1>;
#H; h^3; MinimalPolynomial(h); Order(h);
`), "w\nz\nw + 1\n4\nx^2 + 1\nx^2 + 1\n2\n1\n4\n" +
    "Full Vector space of degree 2 over GF(5)\n25\n2\ntrue\n" +
    "Full KMatrixSpace of 2 by 2 matrices over GF(3^2)\n4\ntrue\n8\nh + 1\ny^3 + y + 1\n7\n");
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
  assert.match(out, /by a reducible polynomial is not supported yet/);
  assert.match(out, /by this polynomial is not supported yet/);
  for (const name of ["PrimitiveElement", "Index"]) {
    assert.ok(out.includes(`Runtime error in '${name}': the choice of generator for this field is not supported yet`), out);
  }
  assert.match(out, /coercion between these field presentations is not supported yet/);
  assert.equal(out.match(/Argument 2 is not a subfield/g)?.length, 2, out);
  assert.equal(out.match(/entries, rows or columns is not supported yet/g)?.length, 2, out);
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
  // Keep the explicit refusals for the first generator choice, the two
  // embedding images and the square matrix coercion. Pin all other lines,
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
e(w);
e(F!1);
A in M;
M!A;
N := KMatrixSpace(F,2,3); N![1,0,0,0,1,0];
[w^2] eq [z^4]; [<w^2,1>] ne [<z^4,1>];
{*w^2*} eq {*z^4*};
[Matrix(F,1,1,[1])] eq [Matrix(K,1,1,[1])];
`), `
>> PrimitiveElement(L);
   ^
Runtime error in 'PrimitiveElement': the choice of generator for this field is\x20
not supported yet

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

>> e(w);
   ^
Runtime error in '!': coercion between these field presentations is not\x20
supported yet

>> e(F!1);
   ^
Runtime error in '!': coercion between these field presentations is not\x20
supported yet
true

>> M!A;
   ^
Runtime error: coercion or membership in a square KMatrixSpace is not supported\x20
yet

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
M := KMatrixSpace(F,2,2); A := Matrix(F,2,2,[1,0,0,1]);
M ne Parent(A); A in KMatrixSpace(K,2,2);
<F eq F, K eq GF(9), w in F, GF(3)!1 in F, M eq KMatrixSpace(F,2,2)>;
`).replace(/\s+/g, " ");
  assert.ok(out.includes("Runtime error in 'ne': Arguments have no covering field"), out);
  assert.ok(out.includes("Runtime error in 'ne': Bad argument types Argument types given: ModMatFld, AlgMat[FldFin]"), out);
  assert.equal(out.match(/membership between these field presentations is not supported yet/g)?.length, 3, out);
  for (const op of ["eq", "+", "IsSubfield", "Degree", "Generator", "Embed", "cat", "[ ... ]", "!"]) {
    const name = op === "[ ... ]" ? op : `'${op}'`;
    assert.ok(out.includes(`Runtime error in ${name}:`) && out.split(`Runtime error in ${name}:`)[1].split(">>")[0].includes(
      "between these field presentations is not supported yet"), out);
  }
  assert.equal(out.match(/Incompatible sequences/g)?.length, 3, out);
  assert.ok(out.endsWith("<true, true, true, true, true> "), out);
});

test("unsupported collection comparisons still refuse, even for equal prime-field entries", () => {
  const out = run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3)|x^2+1>; K<z> := GF(9);
[{w^2}] eq [{z^4}];
{*w^2*} meet {*z^4*};
[VectorSpace(F,2).1] eq [KSpace(K,2).1];
Matrix(F,1,1,[1]) eq Matrix(K,1,1,[1]);
Q<y> := PolynomialRing(F); R<t> := PolynomialRing(K);
[y^2+1] eq [t^2+1];
[w^2] eq [F!2]; [w] eq [w+1]; {*w,w*} eq {*w*};
`).replace(/\s+/g, " ");
  assert.equal(out.match(/between these field presentations is not supported yet/g)?.length, 2, out);
  for (const kind of ["vectors", "matrices", "polynomials"]) {
    assert.ok(out.includes(`comparison of ${kind} over two finite fields`), out);
  }
  assert.ok(out.endsWith("true false false "), out);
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
