// Magma rows: map application and type names in errors (x @ n of a number, maps of maps, long chains).
import { test, assert, WALL, CLI } from "./_shared";

test("a map applied to a residue ring or vector space points at the call and still maps elements", () => {
  const { spawnSync } = require("node:child_process");
  // Magma 2.18-5, including the two calls after the errors.
  const ring = "Z7 := Integers(7); f := hom< Z7 -> Z7 | x :-> x >; f(Z7);";
  const space = "V := VectorSpace(Rationals(), 2); g := hom< V -> V | x :-> x >; g(V);";
  const input = [ring, space, "f(Z7!3);", "g(V![1,2]);"].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, domainError(ring) + domainError(space) + "3\n(1 2)\n");
});

function mapError(line: string, message: string) {
  return "\n>> " + line + "\n" + " ".repeat(3 + line.lastIndexOf("(")) +
    "^\nRuntime error in map application: " + message + "\n\n";
}

function domainError(line: string) {
  return mapError(line, "Element is not in the domain of the map");
}

test("a graph map looks up a structure even when the domain is a large integer range", () => {
  const { spawnSync } = require("node:child_process");
  // Magma 2.18-5: f(F) fails at the call, without a domain error.
  const input = [
    "F := GF(7);",
    "f := pmap< [1..2^63] -> Integers() | [] >;",
    "f(F);",
    "p := map< [1..1] -> Integers() | 1 -> 2 >;",
    "p(F);",
    "p(1);",
    "q := map< {F} -> Integers() | F -> 4 >; q(F);",
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  const failed = "Application of map failed";
  assert.equal(r.stdout, mapError("f(F);", failed) + mapError("p(F);", failed) + "2\n4\n");
});

test("a range rule and its inverse reject structures without taking the range length", () => {
  const { spawnSync } = require("node:child_process");
  const calls = [
    "g := map< [1..10] -> Integers() | x :-> x >; g(F);",
    "s := map< [1..2^63] -> Integers() | x :-> x >; s(F);",
  ];
  // (an inverse is applied to the codomain of the map it inverts, and Magma 2.18-5 names it so)
  const inverse = "i := Inverse(r); i(F);";
  const input = ["F := GF(7);", "r := map< Integers() -> [1..2^63] | x :-> x, y :-> y >;", ...calls, inverse, "g(7);"].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, calls.map(domainError).join("") + mapError(inverse, "Element is not in the codomain of the map") + "7\n");
});

test("a residue ring map rejects a curve and its torsion group at the call", () => {
  const { spawnSync } = require("node:child_process");
  const curve = "R := Integers(7); h := hom< R -> R | x :-> x >; E := EllipticCurve([0,0,0,-1,0]); h(E);";
  const group = "T := TorsionSubgroup(E); h(T);";
  const input = [curve, group, "h(R!6);"].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, domainError(curve) + domainError(group) + "6\n");
});

test("a map applied to a field, polynomial ring, order, vector subspace or matrix space gives the domain error", () => {
  const { spawnSync } = require("node:child_process");
  const rows = [
    ["F", "F := GF(7);"],
    ["P", "P<t> := PolynomialRing(F);"],
    ["S", "S, i := Kernel(Matrix(F, 2, 1, [0,1]));"],
    ["W", "W := Codomain(i);"],
    ["M", "A := Matrix(Rationals(), 1, 2, [1,2]); M := Parent(A);"],
    ["N", "N := Parent(Matrix(F, 1, 2, [1,2]));"],
    ["L", "L := Parent(A*Transpose(A));"],
    ["O", "O := MaximalOrder(QuadraticField(5));"],
  ];
  const calls = rows.map(([d]) => `f := hom< ${d} -> ${d} | x :-> x >; f(${d});`);
  const input = [...rows.map(([, setup]) => setup), ...calls, "h := hom< {F} -> Integers() | x :-> 1 >; h(F);"].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, calls.map(domainError).join("") + "1\n");
});

test("x @ n of a number is Magma's error at the @ without running a later map, and names nested maps in one pass", () => {
  const { spawnSync } = require("node:child_process");
  // (3 @ #[1,2] @ F is (3 @ #[1,2]) @ F: F never runs; a map 27 deep in its own domain is named Map inside, at once)
  const src = [
    "Z := Integers();",
    'f := function(n) print "map ran"; return n + 1; end function;',
    "F := map<Z -> Z | n :-> f(n)>;",
    "3 @ #[1,2] @ F;",
    "M := map<[1] -> Z | n :-> 0>;",
    "for i in [1..27] do M := map<[M,M] -> Z | n :-> 0>; end for;",
    "M @ 4;",
    '"continued";',
  ].join("\n") + "\n";
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  const out = r.stdout.replace(/\s+/g, " ");
  assert.equal(r.signal, null, "it must not run on");
  assert.ok(!out.includes("map ran"), out);
  assert.match(out, /Bad argument types Argument types given: Map\[SeqEnum\[Map\], RngInt\], RngIntElt/, out);
  // (the chain alone: parsed, and Magma's error at its first @, 3 @ 2 of two integers)
  const c = spawnSync(process.execPath, [CLI, "--magma"], { input: src.split("\n").slice(0, 4).join("\n") + "\n", encoding: "utf8", timeout: WALL(60000) });
  const co = c.stdout.replace(/\s+/g, " ");
  assert.ok(!co.includes("map ran") && !co.includes("bad syntax"), co);
  assert.match(co, />> 3 @ #\[1,2\] @ F; \^ Runtime error in '@': Bad argument types Argument types given: RngIntElt, RngIntElt/, co);
  assert.ok(out.includes("continued"), out);
  assert.ok(Date.now() - t0 < WALL(30000), "named in one pass");
});

test("a map of maps on both sides is named in its error in one pass, a long name plainly Map", () => {
  const { spawnSync } = require("node:child_process");
  // (M := map< M -> M | ... > twenty times: each map named once, past a few kB plain Map, never a name doubling per level)
  const src = "M := map< Integers() -> Integers() | x :-> x >;\nfor i in [1..20] do M := map< M -> M | x :-> x >; end for;\nM @ 4;\n\"continued\";\n";
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ["--max-old-space-size=96", CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  const out = r.stdout.replace(/\s+/g, " ");
  assert.equal(r.signal, null, "it must not run on");
  assert.match(out, /Bad argument types Argument types given: Map\[/, out);
  assert.ok(out.includes("continued") && out.length < 20000, out.slice(0, 400));
  assert.ok(Date.now() - t0 < WALL(30000), "named in one pass");
  // (a chain of 1450 maps, each the next one's domain: named to a fixed depth, never the interpreter's stack)
  const deep = spawnSync(process.execPath, [CLI, "--magma"], { input: "Z := Integers();\nM := map<Z -> Z | x :-> x>;\nfor i in [1..1450] do M := map<M -> Z | x :-> 0>; end for;\n-M;\n\"continued\";\n", encoding: "utf8", timeout: WALL(60000) });
  const dout = deep.stdout.replace(/\s+/g, " ");
  assert.match(dout, /Bad argument types Argument types given: Map\[Map\[/, dout.slice(0, 400));
  assert.ok(!dout.includes("RecursionError") && dout.includes("continued"), dout.slice(-400));
  // (301 maps in a chain, 3919 characters: named in full, as Magma's)
  const full = spawnSync(process.execPath, [CLI, "--magma"], { input: "Z := Integers(); M := map<Z -> Z | x :-> x>;\nfor i in [1..300] do M := map<M -> Z | x :-> 0>; end for;\n-M;\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal((full.stdout.replace(/\\\n/g, "").replace(/\s+/g, "").match(/Map\[/g) || []).length, 301, full.stdout.slice(0, 400));
  // (30000 maps in a chain, in a 96 MiB heap: each name dropped once its holder is named; Magma's error, then on)
  const long = spawnSync(process.execPath, ["--max-old-space-size=96", CLI, "--magma"], { input: "Z := Integers(); M := map<Z -> Z | x :-> x>;\nfor i in [1..30000] do M := map<M -> Z | x :-> 0>; end for;\n-M;\nprint \"continued\";\n", encoding: "utf8", timeout: WALL(120000) });
  assert.equal(long.status, 0, long.stderr.slice(-400));
  assert.ok(/Bad argument types/.test(long.stdout) && long.stdout.includes("continued"), long.stdout.slice(-400));
});

test("a coercion map's collection arguments are bounded before any element is made, nested ones together", () => {
  const { spawnSync } = require("node:child_process");
  // (a range past the collection bound, alone or as elements of a sequence whose elements' sizes add past it, at
  // either step and through Inverse: refused in words, in a small heap; one under it is mapped)
  const src = [
    "P<x> := PolynomialRing(Integers()); f := Coercion(P, P); r := [1..600000];",
    "f([1..2000000]);",
    "[1..2000000] @@ f;",
    "f([r, r]);",
    "[r, r] @@ f;",
    "Inverse(f)([r, r]);",
    "s := [[1..70001]] @@ f; Degree(s[1]);",
    '"continued";',
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, ["--max-old-space-size=256", CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stderr.slice(-400));
  const out = r.stdout.replace(/\s+/g, " ");
  assert.equal(out.match(/a sequence of more than \d+ elements is not supported yet/g)?.length, 5, out.slice(0, 2000));
  assert.ok(out.includes("70000") && out.includes("continued"), out.slice(-400));
});
