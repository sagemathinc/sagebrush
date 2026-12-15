// Matrix and polynomial operations over finite fields.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, assert, CLI, WALL } from "./_shared";

test("finite field vector rows and evaluation preserve the matrix algebra", () => {
  const input = [
    "F := GF(5); A := Matrix(F,2,2,[1,2,3,4]); P<x> := PolynomialRing(F);",
    "Matrix(F,2,2,[A[2],A[1]]); Matrix([A[1],A[2]]) eq A;",
    "Evaluate(3*x^2+2*x+4,A) eq 3*A^2+2*A+4;",
    "Evaluate(P!0,A); Evaluate(P!2,A); A;",
    "G<a> := GF(4); R<y> := PolynomialRing(G); B := Matrix(G,2,2,[a,0,1,a+1]);",
    "Evaluate(a*y^2+y+1,B) eq a*B^2+B+1;",
    "H<b> := GF(16); T<z> := PolynomialRing(H);",
    "Resultant(y+a,z+b) eq a+b; Resultant(z+b,y+a) eq a+b;",
    "Parent(Resultant(R!0,z)) eq H;",
    "U<t> := PolynomialRing(GF(8)); Parent(Resultant(t,y+1)) eq GF(64);",
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "[3 4]\n[1 2]\ntrue\ntrue\n[0 0]\n[0 0]\n[2 0]\n[0 2]\n[1 2]\n[3 4]\n" + "true\n".repeat(5));
});

test("Matrix with a field and a sequence of vectors requires dimensions (Magma 2.18-5)", () => {
  const input = "F := GF(5); A := Matrix(F,2,2,[1,2,3,4]); Matrix(F,[A[1],A[2]]) eq A;\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("Runtime error in 'Matrix': Bad argument types\n" +
    "Argument types given: FldFin, SeqEnum[ModTupFldElt[FldFin]]"), r.stdout);
});

test("finite field matrix rows share the vector coercion budget across entries and rows", (t) => {
  // Each descent costs 96096. Split the pair across rows too, and check
  // that the next constructor gets its own budget.
  const input = [
    "F<a> := GF(4); G<b> := GF(2,10);",
    "v := Matrix(G,1,2,[b^341,b^682])[1]; w := Matrix(G,1,1,[b^341])[1];",
    "Matrix(F,1,2,[v]);",
    "Matrix(F,2,1,[w,w]);",
    "Matrix(F,1,2,[b^341,b^682]);",
  ].join("\n") + "\n";
  const dir = mkdtempSync(join(tmpdir(), "sb-ff-matrix-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "limits.json");
  function run(limits: Record<string, number>) {
    writeFileSync(file, JSON.stringify(limits));
    const r = spawnSync(process.execPath, [CLI, "--magma", "--limits", file], { input, encoding: "utf8", timeout: WALL(60000) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.replace(/\s+/g, " ").trim();
  }
  const short = run({ "ff.work": 192191 });
  assert.equal(short.match(/within a bounded amount of work/g)?.length, 3, short);
  assert.equal(run({ "ff.work": 192192 }), "[ a a^2] [ a] [ a] [ a a^2]");
  const small = run({ "ff.embed_max": 256 });
  assert.equal(small.match(/fields of at most 2\^8 elements/g)?.length, 3, small);
});

test("the Resultant catalog entry includes finite fields among the supported cases", () => {
  const file = join(__dirname, "..", "..", "..", "catalog", "magma", "polynomials.json");
  const entries = JSON.parse(readFileSync(file, "utf8"));
  const entry = entries.find((e: { name: string }) => e.name === "Resultant");
  assert.ok(entry.examples.some((e: { code: string }) => e.code.includes("GF(")));
  assert.doesNotMatch(entry.differs.join(" "), /refused for polynomials over a finite field/i);
});
