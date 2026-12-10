// Magma rows: maps applied with @ and their type names in errors (x @ n of a number, maps of maps, long chains).
import { test, assert, WALL, CLI } from "./_shared";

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

test("a map applied to a residue ring, a finite field or a vector space is Magma's domain error at the (, not 'in' Bad argument types (#3456)", () => {
  const { spawnSync } = require("node:child_process");
  // (Magma 2.18-5: each "Element is not in the domain of the map", the caret under the call's "(")
  const src = [
    "Z7 := Integers(7); f := hom< Z7 -> Z7 | x :-> x >;",
    "f(Z7);",
    "V := VectorSpace(Rationals(), 2); g := hom< V -> V | x :-> x >;",
    "g(V);",
    "F := GF(9); k := hom< F -> F | x :-> x >;",
    "k(F);",
    "h := hom< Integers() -> Integers() | x :-> x >;",
    "h(Z7);",
    "f(Z7!3);",
    'print "AFTER";',
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /Bad argument types|not supported yet/, r.stdout);
  for (const call of ["f(Z7);", "g(V);", "k(F);", "h(Z7);"])
    assert.ok(r.stdout.includes(">> " + call + "\n    ^\nRuntime error in map application: Element is not in the domain of the map\n"), call + "\n" + r.stdout);
  assert.match(r.stdout, /\n3\nAFTER\n$/, r.stdout);
});

test("a structure not in a map's domain: a graph map's or an inverse's own error, as Magma's, not a Python TypeError (#3456)", () => {
  const { spawnSync } = require("node:child_process");
  // (Magma 2.18-5: the first map applied decides the error, at the call's "(")
  const src = [
    "R := Integers(7); A := Matrix(GF(7), 1, 1, [1]); D := Parent(A);",
    "p := pmap< D -> Integers() | [] >;",
    "p(R);",
    "f := map< Integers() -> D | x :-> A >;",
    "Inverse(f)(R);",
    "fi := map< Integers() -> Integers() | x :-> x, y :-> y >;",
    "Inverse(fi)(R);",
    'print "AFTER";',
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /TypeError|not in the domain/, r.stdout);
  assert.ok(r.stdout.includes(">> p(R);\n    ^\nRuntime error in map application: Application of map failed\n"), r.stdout);
  assert.ok(r.stdout.includes(">> Inverse(f)(R);\n             ^\nRuntime error in map application: There is no rule for calculating the preimage\n"), r.stdout);
  assert.ok(r.stdout.includes(">> Inverse(fi)(R);\n              ^\nRuntime error in map application: Element is not in the codomain of the map\n"), r.stdout);
  assert.match(r.stdout, /AFTER\n$/, r.stdout);
});
