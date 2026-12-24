// Magma 2.18-5. Keep the order and whitespace of the session's output.
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI, magmaToPython } from "./_shared";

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
    // Pin the second generator independently of the two lookup forms.
    "G<[g]> := Sym(3); i := 2; assert g[i] eq G.i and G.i ne G.1; print G.i;",
    "V<[v]> := VectorSpace(Rationals(), 2); assert v[i] eq V.i and V.i ne V.1;",
  ), "w\nt[1]\n[\n    t[1]\n]\nt[1]\n(1, 2)\n");
});

test("R<[t]> names every variable of a multivariate ring", () => {
  assert.equal(run(
    "R<[t]> := PolynomialRing(Rationals(), 3);",
    "t; t[1]*t[2]-1; R; #t; Universe(t) eq R;",
    "S<[u]> := PolynomialRing(GF(5), 1); u; S;",
    "P<x,y> := PolynomialRing(Rationals(), 2); x*y;",
  ), "[\n    t[1],\n    t[2],\n    t[3]\n]\nt[1]*t[2] - 1\nPolynomial ring of rank 3 over Rational Field\nOrder: Lexicographical\n" +
    "Variables: t[1], t[2], t[3]\n3\ntrue\n[\n    u[1]\n]\nPolynomial ring of rank 1 over GF(5)\nOrder: Lexicographical\nVariables: u[1]\nx*y\n");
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

test("a bar inside a tuple component belongs to the constructor or comprehension", () => {
  assert.equal(run(
    "case <[Integers() | 1],2>: when <[1],2>: print 42; else print 0; end case;",
    "S := [1..2]; case <[i : i in S | i eq 1],2>: when <[1],2>: print 42; else print 0; end case;",
  ), "42\n42\n");
});

test("case arms share witnesses with their surroundings and capture them after selection", () => {
  assert.equal(run(
    "w := 99; b := case< 1 | 1: exists(w){j : j in [1..3] | j gt 1}, default: false >; print b,w;",
    "w := 99; print case< 1 | 1: w, default: exists(w){j : j in [1..3] | j gt 1} >;",
    "w := 99; print case< exists(w){i : i in [1..2] | i eq 2} | true: (function() return w; end function)(), default: 0 >;",
    // A second evaluation of the selector would increment w again. Neither unused result may run.
    "w := 1; print case< exists(w){w+1 : i in [1]} | false: 1 div 0, true: (function() return w; end function)(), default: 1 div 0 >;",
  ), "true 2\n99\n2\n2\n");
});

test("a quoted default is a key and cannot supply a missing default clause", () => {
  const quoted = "print case< 1 | 3: 5, 'default': 42 >;";
  const missing = "print case< 1 | 1: 2 >;";
  const error = (s: string) => `\n>> ${s}\n         ^\nUser error: A default must be given\n`;
  assert.equal(run(quoted, missing, "'default' := 1; print case< 1 | 'default': 42, default: 0 >;"),
    error(quoted) + error(missing) + "42\n");
});

test("symmetric group indices include the identity and inverse generators", () => {
  assert.equal(run(
    "G:=Sym(3); i:=0; print G.i eq Identity(G); i:=-1; print G.i eq G.1^-1;",
    "i:=-2; print G.i eq G.2^-1;",
  ), "true\ntrue\ntrue\n");
});

test("a shared loop source is released on a labelled break and on an error", () => {
  const jump = 'for k in [1] do for x,y in [i : i in [1..3]] do break k; end for; end for; print "ok";';
  const error = "for x,y in [i : i in [1..3]] do print 1 div 0; end for;";
  // Neither program binds a sequence. Inspect the globals after each, before temporary names can be reused.
  const py = [jump, error].map((src) => magmaToPython(src, "<stdin>", { recover: "session" }) +
    "print([k for k, v in list(globals().items()) if isinstance(v, _m.MSeq)])\n").join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `ok\n[]\n\n>> ${error}\n                                           ^\nRuntime error in 'div': Division by zero\n\n[]\n`);
});
