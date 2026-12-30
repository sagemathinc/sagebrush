import test from "node:test";
import assert from "node:assert/strict";

// Magma-mode rows (ec-poly), kept out of test/magma.test.ts so that PRs adding rows don't edit one file (Magma rows
// go in a file of their area; once test/magma/ lands, under it)

// a wall-clock limit or a child process's timeout, scaled by SAGEBRUSH_TIME_SCALE as in test/magma.test.ts
const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);

test("EllipticCurve of a polynomial that isn't monic of degree 3, or with a constant h, is Magma's error; a non-integral coefficient is refused in words", () => {
  const { spawnSync } = require("node:child_process");
  const { join } = require("node:path");
  const cases: [string, RegExp][] = [
    ["P<x> := PolynomialRing(Rationals()); E := EllipticCurve(x^4 + 5);", /Runtime error in 'EllipticCurve': The given polynomial must be monic of degree 3/],
    ["P<x> := PolynomialRing(Rationals()); E := EllipticCurve(3*x^3 - 7);", /Runtime error in 'EllipticCurve': The given polynomial must be monic of degree 3/],
    ["P<x> := PolynomialRing(Rationals()); E := EllipticCurve(x^3 - 5*x + 8, 9);", /Runtime error in 'EllipticCurve': Bad argument types\nArgument types given: RngUPolElt\[FldRat\], RngIntElt/],
    // (with h, Magma checks h's type, then h's degree, then f, in its words for the two-argument form)
    ["P<x> := PolynomialRing(Rationals()); E := EllipticCurve(x^4 + 5, 9);", /Runtime error in 'EllipticCurve': Bad argument types\nArgument types given: RngUPolElt\[FldRat\], RngIntElt/],
    ["P<x> := PolynomialRing(Rationals()); E := EllipticCurve(x^3 - 5*x + 8, x^2 + 6);", /Runtime error in 'EllipticCurve': h polynomial must have degree at most 1/],
    ["P<x> := PolynomialRing(Rationals()); E := EllipticCurve(x^4 + 5, 2*x + 3);", /Runtime error in 'EllipticCurve': f polynomial must be monic of degree 3/],
    ["P<x> := PolynomialRing(Rationals()); E := EllipticCurve(x^4 + 5, x^2 + 6);", /Runtime error in 'EllipticCurve': h polynomial must have degree at most 1/],
    // (f and h in different rings: the degree checks first, then the rings, as Magma 2.18-5's)
    ["X<x> := PolynomialRing(Rationals()); T<t> := PolynomialRing(Integers()); E := EllipticCurve(x^3 - 5*x + 8, t^2 + 6);", /Runtime error in 'EllipticCurve': h polynomial must have degree at most 1/],
    ["X<x> := PolynomialRing(Rationals()); T<t> := PolynomialRing(Integers()); E := EllipticCurve(x^4 + 5, 2*t + 3);", /Runtime error in 'EllipticCurve': f polynomial must be monic of degree 3/],
    ["X<x> := PolynomialRing(Rationals()); T<t> := PolynomialRing(Integers()); E := EllipticCurve(x^3 - 5*x + 8, 2*t + 3);", /Runtime error in 'EllipticCurve': Polynomials must lie in the same ring/],
    ["X<x> := PolynomialRing(Rationals()); T<t> := PolynomialRing(Integers()); E := EllipticCurve(3*x^3 - 7, 2*t + 3);", /Runtime error in 'EllipticCurve': f polynomial must be monic of degree 3/],
    // (a non-integral coefficient, in a sequence or a polynomial: refused in words, not a Python TypeError)
    ["E := EllipticCurve([0, 1, 0, 5/6, -4]);", /EllipticCurve with a non-integral rational\s+coefficient is not supported yet/],
    ["P<x> := PolynomialRing(Rationals()); E := EllipticCurve(x^3 - 5*x + 3/4);", /EllipticCurve with a non-integral rational\s+coefficient is not supported yet/],
  ];
  for (const [src, said] of cases) {
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--magma"], { input: src + '\nprint "AFTER";\n', encoding: "utf8", timeout: WALL(60000) });
    assert.equal(r.status, 0, src + r.stderr);
    assert.match(r.stdout, said, src + "\n" + r.stdout);
    assert.match(r.stdout, /AFTER\n$/, src);
  }
});

