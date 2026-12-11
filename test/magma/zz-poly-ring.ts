// Magma rows: the one polynomial ring over the integers (and the rationals), #3490.  Magma 2.18-5 has one: a function
// field's IntegerRing and ChangeRing to the integers are the session's PolynomialRing(Integers()), so naming any of
// them names it, and a quadratic field's defining polynomial prints in its variable.
import { test, assert, WALL, CLI } from "./_shared";

const runMagma = (src: string) => {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout as string;
};

test("a quadratic field's defining polynomial prints in the one polynomial ring over the integers, however it was named (#3490)", () => {
  // (the issue's three rows, Magma 2.18-5's output: t, q and t; master printed P.1, w and $.1 from its separate copies)
  const head = 'F := FunctionField(Integers()); T<t> := IntegerRing(F); K := QuadraticField(5);\n';
  const rows: [string, string][] = [
    ["P := PolynomialRing(Integers()); print K;", "t^2 - 5"],
    ['P<w> := PolynomialRing(Integers()); AssignNames(~T, ["q"]); print K;', "q^2 - 5"],
    ["Q<y> := PolynomialRing(Rationals()); C := ChangeRing(Q, Integers()); G := FunctionField(Integers()); print K;", "t^2 - 5"],
  ];
  for (const [src, poly] of rows) {
    assert.equal(runMagma(head + src + "\n"), `Quadratic Field with defining polynomial ${poly} over the Rational Field\n`, src);
  }
});

test("a function field's IntegerRing and ChangeRing to the integers or the rationals are the session's one ring (#3490)", () => {
  const out = runMagma([
    "F := FunctionField(Integers()); P := PolynomialRing(Integers()); IntegerRing(F) eq P;",
    "Q<y> := PolynomialRing(Rationals()); ChangeRing(P, Rationals()) eq Q; ChangeRing(Q, Integers()) eq P;",
    "C<z> := ChangeRing(Q, Integers()); IntegerRing(F); P;",
    "G := FunctionField(Rationals()); R<u> := IntegerRing(G); Q;",
  ].join("\n") + "\n");
  assert.equal(out, [
    "true", "true", "true",
    "Univariate Polynomial Ring in z over Integer Ring",
    "Univariate Polynomial Ring in z over Integer Ring",
    "Univariate Polynomial Ring in u over Rational Field",
    "",
  ].join("\n"));
});

test("a function field over the rationals made first, before any PolynomialRing, gives its IntegerRing as the session's ring (#3490)", () => {
  // (a fresh session: no earlier PolynomialRing(Rationals()) supplies the shared ring before the function field's own)
  assert.equal(runMagma("F := FunctionField(Rationals()); P<t> := IntegerRing(F); Q := PolynomialRing(Rationals()); print Q;\n"),
    "Univariate Polynomial Ring in t over Rational Field\n");
});

test("ChangeRing to the integers made first, before any PolynomialRing(Integers()), gives the session's ring (#3490)", () => {
  // (a fresh session: no earlier PolynomialRing(Integers()) supplies the shared ring before ChangeRing's)
  assert.equal(runMagma("P<x> := PolynomialRing(Rationals()); C<t> := ChangeRing(P, Integers()); Q := PolynomialRing(Integers()); print Q;\n"),
    "Univariate Polynomial Ring in t over Integer Ring\n");
});
