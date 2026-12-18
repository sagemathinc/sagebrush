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

test("Matrix with a ring and vector rows requires both dimensions (Magma 2.18-5)", () => {
  const error = (stmt: string, msg: string) => [stmt, `\n>> ${stmt}\n         ^\nRuntime error in 'Matrix': ${msg}\n\n`];
  const bad = (stmt: string, types: string) => error(stmt, "Bad argument types\nArgument types given: " + types);
  const rows = [
    ["F := GF(5); A := Matrix(F,2,2,[1,2,3,4]);", ""],
    ["Matrix(F,2,2,[A[2],A[1]]);", "[3 4]\n[1 2]\n"],
    ["Matrix(2,2,[A[1],A[2]]);", "[1 2]\n[3 4]\n"],
    ["BaseRing(Matrix(2,2,[A[1],A[2]])) eq F;", "true\n"],
    ["Matrix([A[1],A[2]]) eq A;", "true\n"],
    ["Matrix(F,[[1,2],[3,4]]) eq A;", "true\n"],
    bad("Matrix(F,[A[1],A[2]]) eq A;", "FldFin, SeqEnum[ModTupFldElt[FldFin]]"),
    bad("Matrix(Integers(),[A[1],A[2]]);", "RngInt, SeqEnum[ModTupFldElt[FldFin]]"),
    bad("Matrix(F,2,[A[1],A[2]]);", "FldFin, RngIntElt, SeqEnum[ModTupFldElt[FldFin]]"),
    ["B := Matrix(Integers(),2,2,[1,2,3,4]);", ""],
    bad("Matrix(Integers(),[B[1],B[2]]);", "RngInt, SeqEnum[ModTupRngElt[RngInt]]"),
    bad("Matrix(2,[B[1],B[2]]);", "RngIntElt, SeqEnum[ModTupRngElt[RngInt]]"),
    bad("Matrix(Integers(),2,[B[1],B[2]]);", "RngInt, RngIntElt, SeqEnum[ModTupRngElt[RngInt]]"),
    ["Matrix(2,2,[B[1],B[2]]);", "[1 2]\n[3 4]\n"],
    ["Matrix(Integers(),2,2,[B[1],B[2]]);", "[1 2]\n[3 4]\n"],
    ["C := Matrix(Rationals(),2,2,[1,2,3,4]);", ""],
    bad("Matrix(Rationals(),[C[1],C[2]]);", "FldRat, SeqEnum[ModTupFldElt[FldRat]]"),
    ["BaseRing(Matrix([C[1],C[2]]));", "Rational Field\n"],
    ["Matrix(2,2,[C[1],C[2]]);", "[1 2]\n[3 4]\n"],
    ["BaseRing(Matrix(2,2,[C[1],C[2]])) eq Rationals();", "true\n"],
    ["Matrix(Rationals(),2,2,[C[1],C[2]]);", "[1 2]\n[3 4]\n"],
    error("Matrix(1,4,[A[1],A[2]]);", "Length of argument 3 is not 1"),
    error("Matrix(2,2,[A[1]]);", "Length of argument 3 is not 2"),
    error("Matrix(1,4,[B[1],B[2]]);", "Length of argument 3 is not 1"),
    error("Matrix(2,2,[C[1]]);", "Length of argument 3 is not 2"),
    error("Matrix(F,1,4,[A[1],A[2]]);", "Length of argument 4 is not 1"),
    error("Matrix(F,2,2,[A[1]]);", "Length of argument 4 is not 2"),
    ["V := VectorSpace(Rationals(),2); T := [V|];", ""],
    bad("Matrix(Rationals(),T);", "FldRat, SeqEnum[ModTupFldElt[FldRat]]"),
    ["Matrix(T);", "Matrix with 0 rows and 2 columns\n"],
    ["Matrix(Rationals(),0,2,T);", "Matrix with 0 rows and 2 columns\n"],
    ["Matrix(0,2,T);", "Matrix with 0 rows and 2 columns\n"],
    ["BaseRing(Matrix(T)); BaseRing(Matrix(0,2,T));", "Rational Field\nRational Field\n"],
    ["W := RSpace(Integers(),2);", ""],
    bad("Matrix(Integers(),[W|]);", "RngInt, SeqEnum[ModTupRngElt[RngInt]]"),
    // Magma rejects the mixed literal itself. While Sagebrush accepts it,
    // preserve the common ring in either order.
    ["u := Vector([1,2]); w := Vector(Rationals(),[1/2,1/3]);", ""],
    ["Matrix(2,2,[u,w]);", "[  1   2]\n[1/2 1/3]\n"],
    ["Matrix(2,2,[w,u]);", "[1/2 1/3]\n[  1   2]\n"],
    ["Matrix(Rationals(),2,2,[u,w]);", "[  1   2]\n[1/2 1/3]\n"],
    ["Matrix(Rationals(),2,2,[w,u]);", "[1/2 1/3]\n[  1   2]\n"],
    ["BaseRing(Matrix(2,2,[u,C[2]])); BaseRing(Matrix([C[2],u]));", "Rational Field\nRational Field\n"],
  ];
  const input = rows.map(([stmt]) => stmt).join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, rows.map(([, expected]) => expected).join(""));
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
