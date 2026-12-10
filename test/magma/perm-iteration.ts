// Magma rows: iterating over a symmetric group, in Magma's order where it is known.
import { test, assert, WALL, CLI } from "./_shared";

function magma(src: string): string {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, src + r.stderr);
  return r.stdout;
}

test("iterating over Sym(3) takes Magma 2.18-5's order: Id($), (1, 2, 3), (1, 3, 2), (2, 3), (1, 2), (1, 3) (#3454)", () => {
  const order = "Id($)\n(1, 2, 3)\n(1, 3, 2)\n(2, 3)\n(1, 2)\n(1, 3)\n";
  // (each in that order: a for loop, a sequence's and an indexed set's comprehension, SetToSequence; the first of
  // order 2 and of order 3 in it; the product of all of them in it; Sym(2) and Sym(1))
  assert.equal(magma("for i in Sym(3) do print i; end for;\nS := [x : x in Sym(3)]; for x in S do print x; end for;\n" +
    "for x in {@ x : x in Sym(3) @} do print x; end for;\nS := SetToSequence(Sym(3)); for x in S do print x; end for;\n" +
    "exists(w){x : x in Sym(3) | Order(x) eq 2}; w; rep{x : x in Sym(3) | Order(x) eq 3}; &*Sym(3); &*[x : x in Sym(3)];\n" +
    "for i in Sym(2) do print i; end for; for i in Sym(1) do print i; end for;\n"),
    order.repeat(4) + "true\n(2, 3)\n(1, 2, 3)\n(1, 2)\n(1, 2)\nId($)\n(1, 2)\nId($)\n");
});

test("iterating over Sym(n), n > 3, is refused where Magma's order would show, and works where it can't (#3454)", () => {
  // (Magma's order for these isn't known: refused in words, as other permutation groups' iteration is)
  const refused = ["for i in Sym(4) do print i; end for;", "[x : x in Sym(4)];", "{@ x : x in Sym(4) @};", "[* x : x in Sym(4) *];",
    "[<x, y> : x, y in Sym(4)];", "exists(w){x : x in Sym(4) | Order(x) eq 2};", "rep{x : x in Sym(4)};", "&*[x : x in Sym(4)];",
    "&*Sym(4);", "SetToSequence(Sym(5));", "#[x : x in Sym(4)][1];", "&+[[Order(x) : x in Sym(4)]][1];"];
  // (one session: each statement's error is reported and the input goes on)
  const out = magma(refused.join("\n") + '\nprint "AFTER";\n');
  assert.equal(out.replace(/\s+/g, " ").match(/iterating over Sym\([45]\) in Magma's order is not supported yet/g)?.length, refused.length, out);
  assert.match(out, /AFTER\n$/);
  // (a count, a commutative reduction, a set and a quantifier without a witness don't show the order)
  assert.equal(magma("&+[ Order(x) : x in Sym(4) ]; #{ x : x in Sym(4) | Sign(x) eq 1 }; #[x : x in Sym(4) | Order(x) eq 2];\n" +
    "exists{x : x in Sym(4) | Order(x) eq 4}; forall{x : x in Sym(4) | Order(x) le 4}; {Order(x) : x in Sym(4)}; &and[Order(x) le 4 : x in Sym(4)];\n" +
    "#Set(Sym(4)); &join[{Order(x)} : x in Sym(5)];\n"),
    "67\n12\n9\ntrue\ntrue\n{ 1, 2, 3, 4 }\ntrue\n24\n{ 1, 2, 3, 4, 5, 6 }\n");
});

test("# and commutative &-reductions over Sym(n), n > 3, work through parentheses, cat and the count's own operators; inexact or ordered elements are refused (#3454 review)", () => {
  // (a count of any comprehension, parenthesized or not, and what applies to the count: #x^2 is (#x)^2, #x @ f is (#x) @ f)
  assert.equal(magma("#([x : x in Sym(4)]); #{@ x : x in Sym(4) @}; #[* x : x in Sym(4) *]; #[x : x in Sym(4)]^2;\n" +
    "f := map<Integers() -> Integers() | a :-> a+1>; #[x : x in Sym(4)] @ f;\n" +
    // (a sum or product of integers or rationals, through parentheses and cat)
    "&+([Order(x) : x in Sym(4)]); &+([Order(x) : x in Sym(4)] cat [1]); &*[Order(x) : x in Sym(4)]; &+[1/Order(x) : x in Sym(4)];\n"),
    "24\n24\n24\n576\n25\n67\n68\n13759414272\n29/3\n");
  // (an indexed union's index, a sum of reals' rounding and a product of permutations would show the order)
  const refused = ["U := &join[{@ x @} : x in Sym(4)];", "&+[Order(x) * 1.0 : x in Sym(4)];", "&*([x : x in Sym(4)]);", "&*[x : x in Sym(4)];",
    "&cat[[x] : x in Sym(4)];", "&+([Order(x) : x in Sym(4)][1..3]);"];
  const out = magma(refused.join("\n") + '\nprint "AFTER";\n');
  assert.equal(out.replace(/\s+/g, " ").match(/iterating over Sym\(4\) in Magma's order is not supported yet/g)?.length, refused.length, out);
  assert.match(out, /AFTER\n$/);
});
