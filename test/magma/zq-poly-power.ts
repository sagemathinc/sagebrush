// Powers in the univariate polynomial rings over the integers and rationals.
import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function session(rows: string[], heap: number, timeout: number) {
  const input = ["R<x> := PolynomialRing(Integers());", ...rows, '"continued";', ""].join("\n");
  const r = spawnSync(process.execPath, [`--max-old-space-size=${heap}`, CLI, "--magma"],
    { input, encoding: "utf8", timeout: WALL(timeout) });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  const out = r.stdout.trim().replace(/\s+/g, " ");
  assert.match(out, / continued$/, out);
  return out;
}

// Four quick parts share one session, its start included in their 5 s: starting one is most of its time. Each part starts with the ring R<x> and ends
// with "continued", as a session of its own does.
const parts = {
  degrees: ["x^(2^23);", "x^(2^30);", "f := x+1;", "f ^:= 2^40;", "print f;"],
  dense: ["(x+1)^(2^14);", "Q<y> := PolynomialRing(Rationals());", "(y+1)^(2^14);"],
  zero: ["e := GF(7)!0; e ^:= -1;", "b := GF(4)!0; b ^:= -2;", "f := R!0; f ^:= -1;", "e := GF(7)!3; e ^:= -1; e;"],
  roots: [
    "G<u> := PolynomialRing(GF(101)); b, s := IsSquare((60*u - 2)^2); b; s^2 eq (60*u - 2)^2; Sqrt(4*u^2)^2 eq 4*u^2;",
    "b, s := IsSquare(2*u^2); b; assigned s;",
    "H<h> := FunctionField(GF(7)); IsSquare(h);",
  ],
};
let outputs: string[] | undefined;
function part(name: keyof typeof parts) {
  const names = Object.keys(parts) as (keyof typeof parts)[];
  outputs ??= session(names.flatMap((n, i) => i ? ['"continued";', "R<x> := PolynomialRing(Integers());", ...parts[n]] : parts[n]), 2048, 5000)
    .split(/(?<= continued) /);
  assert.equal(outputs.length, names.length, outputs.join("\n"));
  return outputs[names.indexOf(name)];
}

test("polynomial powers over the integers check the degree before squaring, including ^:=", () => {
  const out = part("degrees");
  assert.equal(out.match(/Not enough memory for this computation\. A polynomial of degree more than \d+ needs about/g)?.length, 3, out);
  assert.ok(out.endsWith(" x + 1 continued"), out);
});

test("dense polynomial powers check the coefficient sizes before squaring", () => {
  const out = part("dense");
  const words = "Not enough memory for this computation. A polynomial power of degree 16384 needs about 3.3 GB";
  assert.equal(out.split(words).length - 1, 2, out);
});

test("rational polynomial power admission counts the common denominator and preserves the assignment target", () => {
  // The bound uses 1 numerator bit plus 16 bits for 251*257. Counting only the larger denominator (9 bits) would admit
  // this: the power needs 1.3 GB, more than this heap of 1 GB.
  const out = session(["Q<y> := PolynomialRing(Rationals());", "g := y/251 + 1/257;", "g ^:= 4000;", "print g;"], 1024, 5000);
  assert.match(out, /A polynomial power of degree 4000 needs about 1\.3 GB/);
  assert.match(out, /1\/251\*y \+ 1\/257 continued$/);
});

test("a rational polynomial power is bounded without clearing its denominators first, in a small heap too", () => {
  // The lcm of 1 .. 10000 has 14447 bits: the cleared coefficients are never made, so neither the heap nor the
  // engine's reply limit is reached before the refusal, and f keeps its value.
  for (const [n, heap] of [[10000, 96], [14000, 2048]]) {
    const out = session([
      "Q<y> := PolynomialRing(Rationals());",
      `f := Q![1/i : i in [1..${n}]];`,
      "f ^:= 2;",
      "Degree(f);",
    ], heap, 60000);
    assert.match(out, new RegExp(`A polynomial power of degree ${2 * (n - 1)} needs about [0-9.]+ GB`), out);
    assert.match(out, new RegExp(` ${n - 1} continued$`), out);
  }
});

test("a dense polynomial power within the degree bound refuses in words in a 96 MiB heap", () => {
  const out = session(["(x+1)^3000;"], 96, 30000);
  assert.match(out, /Not enough memory for this computation\. A polynomial power of degree 3000 needs about/);
});

test("ordinary polynomial powers keep their degree, coefficients and ring", () => {
  const out = session([
    "f := x+1; f^0; f^1; (R!0)^1000;",
    "f ^:= 1000; Degree(f); LeadingCoefficient(f); Coefficient(f,0); Coefficient(f,1);",
    "Q<y> := PolynomialRing(Rationals()); g := (2*y^3 - y/3 + 5)^200;",
    "Degree(g); LeadingCoefficient(g) eq 2^200; Coefficient(g,0) eq 5^200; Coefficient(g,1) eq -200*5^199/3;",
    "h := x^100000; Degree(h); LeadingCoefficient(h); Coefficient(h,0);",
    "c := (R!2)^(2^20); Degree(c); LeadingCoefficient(c) eq 2^(2^20); Parent(c) eq R;",
    "Degree(c^1); c^1 eq c;",
    "m := (-y/3)^3; m; Parent(m) eq Q;",
  ], 2048, 30000);
  assert.equal(out, "1 x + 1 0 1000 1 1 1000 600 true true true 100000 1 0 0 true true 0 true -1/27*y^3 true continued");
});

test("a finite field's zero has no inverse for x ^:= -1 either (Magma 2.18-5 leaves 0 there, though its x^-1 is this error)", () => {
  const out = part("zero");
  assert.equal(out.split("Runtime error in '^:=': Illegal negative power of zero element").length - 1, 2, out);
  assert.ok(out.endsWith("Runtime error in '^:=': Argument 1 is not invertible 5 continued"), out);
});

test("IsSquare and Sqrt over GF(p), p = 1 mod 4: a root in the ring, whichever of the two (Magma's choice there is its own)", () => {
  const out = part("roots");
  assert.equal(out, "true true true false false false continued");
});

test("a constant's negative assignment power is admitted as the positive power it makes", () => {
  const out = session(["Q<x> := PolynomialRing(Rationals()); p := Q!(1/2); p ^:= -(2^24);", "p;"], 128, 60000);
  assert.match(out, /Not enough memory for this computation\. A polynomial power of degree 0 needs about 202 MB/);
  assert.match(out, /1\/2 continued$/);
});

test("square roots over GF(p), its extensions and the integers: large answers", () => {
  const out = session([
    "P<x> := PolynomialRing(GF(7)); f := (x^16000 + x^3 + x + 5)^2; b, r := IsSquare(f); b; r^2 eq f; IsSquare(f + x);",
    "IsSquare(x^100000 + 2*x^50000 + 1 + x);",
    "R<v> := PolynomialRing(GF(9)); f := (v^100 + v + 1)^2; b, r := IsSquare(f); b; r^2 eq f;",
    "G<g> := PolynomialRing(GF(101)); f := G![(i^3 + 7*i + 1) mod 101 : i in [0..700]]; b, r := IsSquare(f*f); b; r^2 eq f^2; IsSquare(f*f + g);",
    "Z<w> := PolynomialRing(Integers()); f := w^40000 - 3*w^2 + w - 7; g := f*f; b, r := IsSquare(g); b; r eq f; IsSquare(g + 1);",
  ], 2048, 60000);
  assert.equal(out, "true true false false true true true true false true true false continued");
});
