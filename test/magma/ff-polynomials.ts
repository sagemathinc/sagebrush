// Matrix and polynomial operations over finite fields.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, assert, CLI, WALL } from "./_shared";

test("finite field vector rows and evaluation preserve the matrix algebra", () => {
  const input = [
    "F := GF(5); A := Matrix(F,2,2,[1,2,3,4]); P<x> := PolynomialRing(F);",
    "Matrix(F,2,2,[A[2],A[1]]); Matrix(F,[A[1],A[2]]) eq A;",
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

test("the Resultant catalog entry includes finite fields among the supported cases", () => {
  const file = join(__dirname, "..", "..", "..", "catalog", "magma", "polynomials.json");
  const entries = JSON.parse(readFileSync(file, "utf8"));
  const entry = entries.find((e: { name: string }) => e.name === "Resultant");
  assert.ok(entry.examples.some((e: { code: string }) => e.code.includes("GF(")));
  assert.doesNotMatch(entry.differs.join(" "), /refused for polynomials over a finite field/i);
});
