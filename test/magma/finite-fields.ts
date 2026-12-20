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

test("collections propagate unknown field comparisons even for equal prime-field entries", () => {
  // Both powers below are 2 in characteristic 3. No choice of embedding can change that.
  const out = run(`P<x> := PolynomialRing(GF(3)); F<w> := ext<GF(3)|x^2+1>; K<z> := GF(9);
[w^2] eq [z^4];
[<w^2,1>] ne [<z^4,1>];
[{w^2}] eq [{z^4}];
{*w^2*} eq {*z^4*};
{*w^2*} meet {*z^4*};
[VectorSpace(F,2).1] eq [KSpace(K,2).1];
[Matrix(F,1,1,[1])] eq [Matrix(K,1,1,[1])];
Q<y> := PolynomialRing(F); R<t> := PolynomialRing(K);
[y^2+1] eq [t^2+1];
[w^2] eq [F!2]; [w] eq [w+1]; {*w,w*} eq {*w*};
`).replace(/\s+/g, " ");
  assert.equal(out.match(/between these field presentations is not supported yet/g)?.length, 5, out);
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
