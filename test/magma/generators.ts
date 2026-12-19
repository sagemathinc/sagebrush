// Magma 2.18-5. Keep the order and whitespace of the session's output.
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

function run(...lines: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], {
    input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("generator indices are variables and R<[t]> binds a sequence of indexed names", () => {
  // The one-variable specialization of the three-variable naming example.
  assert.equal(run(
    "F<w> := GF(8); i := 1; F.i;",
    "R<[t]> := PolynomialRing(Rationals()); t[1]; t;",
    "R.i;",
    // On structures with more than one generator, compare the two access forms.
    "G<[g]> := Sym(3); i := 2; assert g[i] eq G.i and G.i ne G.1;",
    "V<[v]> := VectorSpace(Rationals(), 2); assert v[i] eq V.i and V.i ne V.1;",
  ), "w\nt[1]\n[\n    t[1]\n]\nt[1]\n");
});

test("bracketed and ordinary generator names keep the multivariate ring refusal", () => {
  const out = run(
    "P<x,y> := PolynomialRing(Rationals(), 2);",
    "R<[t]> := PolynomialRing(Rationals(), 3);",
  );
  const refusal = "Runtime error in 'PolynomialRing': PolynomialRing in more than one variable (or \nwith weights) is not supported yet\n";
  assert.equal(out.split(refusal).length, 3, out);
});

test("for x, y in S visits all pairs with y varying fastest, and Explode returns separate values", () => {
  assert.equal(run(
    "a, b := Explode([3,4]); a, b;",
    "for x, y in [1,2] do print x, y; end for;",
    "for a, b in [1,2] do print a, b; end for; a, b;",
  ), "3 4\n1 1\n1 2\n2 1\n2 2\n1 1\n1 2\n2 1\n2 2\n3 4\n");
});

test("case statements and case expressions select the matching branch or the default", () => {
  assert.equal(run(
    "c := 2;",
    "case c:",
    '  when 1: print "one";',
    '  when 2: print "two";',
    '  else print "other";',
    "end case;",
    'r := case< c | 1: "one", 2: "two", default: "other" >; r;',
    'case< 1 | 1: "one", 2: 1 div 0, default: 1 div 0 >;',
    'case< 3 | 1: "one", 2: "two", default: "other" >;',
  ), "two\ntwo\none\nother\n");
});
