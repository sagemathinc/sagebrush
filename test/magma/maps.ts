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
  // The first opening parenthesis in the last statement points at the map, even in k(Integers()).
  return "\n>> " + line + "\n" + " ".repeat(3 + line.indexOf("(", line.lastIndexOf("; "))) +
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

test("graph maps coerce targets into the codomain at construction", () => {
  const { spawnSync } = require("node:child_process");
  // Magma 2.18-5 gives RngQuadElt and false for h. Refuse the order at construction until we have its elements.
  const order = "h := map<{1,2} -> O | [<1, K!2>, <2, K!3>]>; Type(h(1)); IsUnit(h(1));";
  const integer = "q := map<{1,2} -> Integers() | [<1, 1/2>, <2, 3>]>;";
  const rectangular = "t := map<{1,2} -> N | [<1, 3>, <2, 4>]>;";
  const input = [
    "K<a> := QuadraticField(5); O := MaximalOrder(K);",
    order,
    "F := GF(7); M := Parent(Matrix(F,2,2,[1,0,0,1]));",
    "g := map<{1,2} -> M | [<1, 3>, <2, 10>]>; g(1) eq g(2); g(1); Parent(g(1)) eq M;",
    "g2 := map<{1,2} -> M | 1 -> 3, 2 -> 10>; g2(2);",
    integer,
    "r := map<{1,2} -> Rationals() | [<1, 2>, <2, 3>]>; Parent(r(1));",
    "s := map<{1,2} -> GF(7) | [<1, 10>, <2, 3>]>; s(1); Parent(s(1));",
    "N := Parent(Matrix(Rationals(),1,2,[1,2]));",
    rectangular,
    "Image(s);", // reads the stored graph without applying the map
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  const badPair = "Runtime error in map< ... >: argument 1 does not yield a pair or a set or \nsequence of pairs in the map's graph\n\n";
  const unassigned = "User error: Identifier 'h' has not been declared or assigned\n";
  assert.equal(r.stdout,
    "\n>> " + order + "\n           ^\nRuntime error in map< ... >: a map into a maximal order is not supported yet\n\n" +
    "\n>> " + order + "\n                                                     ^\n" + unassigned +
    "\n>> " + order + "\n                                                                   ^\n" + unassigned +
    "true\n[3 0]\n[0 3]\ntrue\n[3 0]\n[0 3]\n" +
    "\n>> " + integer + "\n           ^\n" + badPair +
    "Rational Field\n3\nFinite field of size 7\n" +
    "\n>> " + rectangular + "\n           ^\n" + badPair +
    "{ 3 }\n");
});

test("graph images count distinct matrix and polynomial targets over a finite field", () => {
  const { spawnSync } = require("node:child_process");
  const input = [
    "M := Parent(Matrix(GF(7),2,2,[1,0,0,1])); g := map<{1} -> M | 1 -> 3>; #Image(g);",
    "P<x> := PolynomialRing(GF(7)); g := map<{1} -> P | 1 -> 3>; #Image(g); g(1); Parent(g(1)) eq P;",
    "g := map<{1,2,3} -> M | 1 -> 3, 2 -> 10, 3 -> 4>; #Image(g);",
    "g := map<{1,2,3} -> P | 1 -> 3, 2 -> 10, 3 -> 4>; #Image(g);",
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "1\n1\n3\ntrue\n2\n2\n");
});

test("graph targets reject invalid coercions and use the collection universe", () => {
  const { spawnSync } = require("node:child_process");
  // Magma 2.18-5 continues the session after each constructor error.
  const boolean = "K<a> := QuadraticField(5); h := map<{1} -> K | 1 -> true>;";
  const string = 'h := map<{1} -> K | 1 -> "3">;';
  const fraction = 'h := map<{1} -> K | 1 -> "1/0">;';
  const nested = 'h := map<{1} -> K | 1 -> ["1/0"]>;';
  const rational = "r := map<{1} -> Rationals() | 1 -> GF(5)!2>;";
  const integer = "z := map<{1} -> Integers() | 1 -> GF(5)!2>;";
  const input = [
    boolean, string, fraction, nested,
    "h := map<{1} -> K | 1 -> 3>; Parent(h(1)) eq K;",
    rational, integer,
    "g := map<{1} -> {K!2} | 1 -> 2>; Type(g(1)); IsUnit(g(1));",
    "g := map<{1} -> [1..3] | 1 -> Rationals()!2>; Type(g(1));",
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  const badPair = "Runtime error in map< ... >: argument 1 does not yield a pair or a set or \nsequence of pairs in the map's graph\n\n";
  const rejected = (line: string) => "\n>> " + line + "\n           ^\n" + badPair;
  assert.equal(r.stdout,
    "\n>> " + boolean + "\n                                      ^\n" + badPair +
    rejected(string) + rejected(fraction) + rejected(nested) + "true\n" +
    rejected(rational) + rejected(integer) + "FldQuadElt\ntrue\nRngIntElt\n");
});

test("graph maps store matrices over the collection's base ring", () => {
  const { spawnSync } = require("node:child_process");
  // Magma 2.18-5. Equal entries alone cannot distinguish these images.
  const checks = [
    "[ IsUnit(Determinant(g(i))) : i in [1,2] ];",
    "BaseRing(g(1)); BaseRing(g(2));",
  ];
  const input = [
    "A := Matrix(Integers(),2,2,[1,2,3,4]);",
    "B := Matrix(Rationals(),2,2,[1,2,3,4]);",
    "D := [Parent(B) | B];",
    "g := map<{1,2} -> D | 1 -> A, 2 -> B>;",
    ...checks,
    "g := map<{1,2} -> D | [<1, A>, <2, B>]>;",
    ...checks,
    "D := {Parent(B) | B};",
    "g := map<{1,2} -> D | 1 -> A, 2 -> B>;",
    ...checks,
    "g := map<{1,2} -> D | [<1, A>, <2, B>]>;",
    ...checks,
    "g := map<{1,2} -> [B] | 1 -> A, 2 -> B>;",
    ...checks,
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "[ true, true ]\nRational Field\nRational Field\n".repeat(5));
});

test("graph maps check membership after converting to the collection universe", () => {
  const { spawnSync } = require("node:child_process");
  const outside = "g := map<{1} -> [F | 3] | 1 -> 11>;";
  const input = [
    "Q := Rationals(); F := GF(7); K<a> := QuadraticField(5); R := Integers(7);",
    "g := map<{1} -> [Q | 2] | 1 -> 2>; Parent(g(1));",
    "g := map<{1} -> {F | 3} | 1 -> 10>; Parent(g(1)); g(1);",
    "g := map<{1} -> [K | 2] | 1 -> 2>; Parent(g(1)) eq K;",
    "g := map<{1} -> [R | 3] | 1 -> 10>; Parent(g(1)) eq R; g(1);",
    outside,
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout,
    "Rational Field\nFinite field of size 7\n3\ntrue\ntrue\n3\n" +
    "\n>> " + outside + "\n           ^\nRuntime error in map< ... >: argument 1 does not yield a pair or a set or \nsequence of pairs in the map's graph\n\n");
});

test("graph validation preserves a conversion refusal", () => {
  const { spawnSync } = require("node:child_process");
  const py = [
    "import _magma as m",
    "class RefusingSpace:",
    "    def _magma_coerce(self, x):",
    "        raise NotImplementedError('budget exceeded')",
    "try:",
    "    m._validate_map_graph([(1, 2)], [1], 'map', m.MSeq([1]), RefusingSpace(), 'map< ... >')",
    "except NotImplementedError as e:",
    "    print(e)",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "budget exceeded\n");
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
    ["O", "K<a> := QuadraticField(5); O := MaximalOrder(K);"],
  ];
  const calls = rows.map(([d]) => `f := hom< ${d} -> ${d} | x :-> x >; f(${d});`);
  // Magma 2.18-5 rejects these other structures at the call as well.
  calls.push("k := map< O -> Integers() | x :-> Norm(x) >; k(K);", "k(Integers());");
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
  assert.equal(out.match(/Not enough memory for this computation\. A sequence of more than \d+ elements needs about/g)?.length, 5, out.slice(0, 2000));
  assert.ok(out.includes("70000") && out.includes("continued"), out.slice(-400));
});

const orderCoercion = "Runtime error in '!': coercion (!) into this structure is not supported yet\n\n";

test("matrix maps admit elements and reject the wrong shape, and maximal order coercion refuses", () => {
  const { spawnSync } = require("node:child_process");
  // The session continues after the unsupported coercion and the domain error.
  const src = [
    "A := Matrix(Rationals(), 1, 2, [1,2]); M := Parent(A);",
    "f := hom< M -> M | x :-> x >; f(A);",
    "g := map< M -> Rationals() | x :-> x[1][2] >; g(A);",
    "B := Matrix(Rationals(), 2, 2, [1,2,3,4]); h := map< Parent(B) -> Rationals() | x :-> Determinant(x) >; h(B);",
    "O := MaximalOrder(QuadraticField(5)); k := map< O -> Integers() | x :-> Norm(x) >; k(O!2);",
    "F := GF(7); N := Parent(Matrix(F,1,2,[1,2])); m := map< N -> F | x :-> x[1][1] >; m(Matrix(F,1,2,[3,4]));",
    "f(B);",
    "A in M;",
    "B in M;",
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout,
    "[1 2]\n2\n-2\n" +
    "\n>> O := MaximalOrder(QuadraticField(5)); k := map< O -> Integers() | x :-> Norm(x) >; k(O!2);\n                                                                                         ^\n" + orderCoercion +
    "3\n\n>> f(B);\n    ^\nRuntime error in map application: Element is not in the domain of the map\n\ntrue\n\n>> B in M;\n     ^\nRuntime error in 'in': Bad argument types\n\n");
});

test("maximal order membership and matrix coercion into map domains and codomains", () => {
  const { spawnSync } = require("node:child_process");
  // Magma 2.18-5. A matrix can coerce into a map's domain even when in raises an error.
  // Maximal orders support membership only. A map must never run its rule on a substitute.
  const src = [
    "A := Matrix(Rationals(),1,2,[1,2]); M := Parent(A);",
    "C := Matrix(Integers(),1,2,[1,2]); L := Parent(C);",
    "D := Matrix(Rationals(),1,2,[1,1/7]);",
    "N := Parent(Matrix(GF(7),1,2,[1,2]));",
    "C in L;",
    "C in Parent(A);",
    "A in L;",
    "D in L;",
    "Transpose(C) in L;",
    "C in N;",
    "Matrix(GF(5),1,2,[1,2]) in N;",
    "Matrix(GF(7),2,1,[1,2]) in N;",
    "f := hom< M -> M | x :-> x >; f(A);",
    "f(C);",
    "Parent(f(C)) eq M;",
    "g := map< L -> Integers() | x :-> x[1][2] >; g(A);",
    "g(D);",
    "m := map< N -> GF(7) | x :-> x[1][1] >; m(Matrix(GF(7),1,2,[3,4]));",
    "m(C);",
    "m(A);",
    "m(Matrix(GF(5),1,2,[3,4]));",
    "K<a> := QuadraticField(5); O := MaximalOrder(K);",
    "k := map< O -> Integers() | x :-> Norm(x) >; k(O!2);",
    "k((1+a)/2);",
    "k(a/2);",
    "k(2);",
    "(1+a)/2 in O;",
    "(a/2) in O;",
    "((O!1)/2) in O;",
    "QuadraticField(3).1 in O;",
    "u := (1+a)/2; t := O!u; Norm(t), Parent(t) eq O;",
    "Q := Rationals(); M := Parent(Matrix(Q,2,2,[1,2,3,4])); h := map<M -> Q | x :-> Determinant(x)>; h(2);",
    "h(1/2);",
    "M!3;",
    "N := Parent(Matrix(Q,1,2,[1,2])); f := map<N -> N | x :-> x>; f(2);",
    "L := Parent(Matrix(Integers(),2,2,[1,2,3,4])); g := map<L -> Integers() | x :-> Determinant(x)>; g(1/2);",
    "g(3);",
    "F := Parent(Matrix(GF(7),2,2,[1,2,3,4])); m := map<F -> GF(7) | x :-> Determinant(x)>; m(3);",
    "2 in M;",
    "A := Matrix(Integers(),1,2,[1,2]); N := Parent(Matrix(Rationals(),1,2,[1,2])); g2 := map<N -> N | x :-> x, y :-> y>; Inverse(g2)(A);",
    "Parent(Inverse(g2)(A)) eq N;",
    "Inverse(g2)(Matrix(Q,2,2,[1,2,3,4]));",
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  const orderMap = "Runtime error in map application: application of a map on a maximal order is not\nsupported yet\n\n";
  const incompatible = "Runtime error in 'in': Arguments are not compatible\n\n";
  const domain = "Runtime error in map application: Element is not in the domain of the map\n\n";
  assert.equal(r.stdout,
    "true\n" +
    "\n>> C in Parent(A);\n     ^\n" + incompatible +
    "\n>> A in L;\n     ^\n" + incompatible +
    "\n>> D in L;\n     ^\n" + incompatible +
    "\n>> Transpose(C) in L;\n                ^\n" + incompatible +
    "\n>> C in N;\n     ^\n" + incompatible +
    "\n>> Matrix(GF(5),1,2,[1,2]) in N;\n                           ^\n" + incompatible +
    "\n>> Matrix(GF(7),2,1,[1,2]) in N;\n                           ^\n" + incompatible +
    "[1 2]\n[1 2]\ntrue\n2\n" +
    "\n>> g(D);\n    ^\n" + domain +
    "3\n1\n1\n" +
    "\n>> m(Matrix(GF(5),1,2,[3,4]));\n    ^\n" + domain +
    "\n>> k := map< O -> Integers() | x :-> Norm(x) >; k(O!2);\n                                                   ^\n" + orderCoercion +
    "\n>> k((1+a)/2);\n   ^\n" + orderMap +
    "\n>> k(a/2);\n   ^\n" + orderMap +
    "\n>> k(2);\n   ^\n" + orderMap +
    "true\nfalse\n" +
    "\n>> ((O!1)/2) in O;\n      ^\n" + orderCoercion +
    "\n>> QuadraticField(3).1 in O;\n                       ^\nRuntime error in 'in': Bad argument types\n\n" +
    "\n>> u := (1+a)/2; t := O!u; Norm(t), Parent(t) eq O;\n                       ^\n" + orderCoercion +
    "\n>> u := (1+a)/2; t := O!u; Norm(t), Parent(t) eq O;\n                                ^\nUser error: Identifier 't' has not been declared or assigned\n" +
    "4\n1/4\n[3 0]\n[0 3]\n" +
    "\n>> N := Parent(Matrix(Q,1,2,[1,2])); f := map<N -> N | x :-> x>; f(2);\n                                                                  ^\n" + domain +
    "\n>> L := Parent(Matrix(Integers(),2,2,[1,2,3,4])); g := map<L -> Integers() | x :-> Determinant(x)>; g(1/2);\n                                                                                                     ^\n" + domain +
    "9\n2\ntrue\n[1 2]\ntrue\n" +
    "\n>> Inverse(g2)(Matrix(Q,2,2,[1,2,3,4]));\n              ^\n" +
    "Runtime error in map application: Element is not in the codomain of the map\n\n");
});

test("map rules and inverse rules return matrices and refuse maximal order images", () => {
  const { spawnSync } = require("node:child_process");
  // Magma 2.18-5 gives false for both order queries. Until order elements exist, refuse both.
  // The inverse matrix follows from the same scalar conversion as the forward rule.
  const src = [
    "K<a> := QuadraticField(5); O := MaximalOrder(K);",
    "j := map<Integers() -> O | n :-> K!n>;",
    "Type(j(2)) eq Type(K!2);",
    "IsUnit(j(2));",
    "j(2);",
    "j({});",
    "k := map<O -> Integers() | x :-> 2, y :-> K!y>;",
    "Inverse(k)(2);",
    "F := GF(7);",
    "M := Parent(Matrix(F,2,2,[1,0,0,1]));",
    "f := map<Integers() -> M | n :-> n>;",
    "f(3) eq f(10);",
    "f(3);",
    "Parent(f(3)) eq M;",
    "Q := Rationals(); MQ := Parent(Matrix(Q,2,2,[1,2,3,4]));",
    "e := map<Integers() -> MQ | n :-> n/2>; e(3);",
    "g := map<M -> M | x :-> x, y :-> 3>; Inverse(g)(M!1);",
    "Inverse(g)(Matrix(F,2,2,[1,0,0,1]));",
    "c := map<Integers() -> M | n :-> Matrix(Integers(),2,2,[n,8,9,10])>;",
    "c(11);",
    "N := Parent(Matrix(Q,1,2,[1,2]));",
    "d := map<Integers() -> N | n :-> n>;",
    "d(3);",
    "b := map<N -> M | n :-> Transpose(n), y :-> y>;",
    "Inverse(b)(M!1);",
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  const order = "Runtime error in map application: a map into a maximal order is not supported \nyet\n\n";
  const codomain = "Runtime error in map application: Element is not in the codomain of the map\n\n";
  assert.equal(r.stdout,
    "\n>> Type(j(2)) eq Type(K!2);\n   ^\n" + order +
    "\n>> IsUnit(j(2));\n   ^\n" + order +
    "\n>> j(2);\n   ^\n" + order +
    "\n>> j({});\n   ^\n" + order +
    "\n>> Inverse(k)(2);\n   ^\n" + order +
    "true\n[3 0]\n[0 3]\ntrue\n[3/2   0]\n[  0 3/2]\n[3 0]\n[0 3]\n[3 0]\n[0 3]\n[4 1]\n[2 3]\n" +
    "\n>> d(3);\n    ^\n" + codomain +
    "\n>> Inverse(b)(M!1);\n             ^\n" + codomain);
});
