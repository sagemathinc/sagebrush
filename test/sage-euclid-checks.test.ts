import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Euclidean spaces (lib/_sage_manifolds.py): the argument checks Sage makes,
// where Sagebrush answered silently (audit B1870 P1 items 1-6). The expected
// values are Sage 10.10's as the audit reports them: this host's Sage cannot
// build a Euclidean space (its Maxima library is unavailable), so there is no
// sage-tests oracle.
const PRE = "from sage.manifolds.operators import curl\nE.<x,y> = EuclideanSpace()\nE3 = EuclideanSpace(3)\n";
const sage = (src: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", PRE + src], { encoding: "utf8" }).trim();
// the value, else the class of what it raised
const r = (expr: string) => sage("try:\n    print(" + expr + ")\nexcept Exception as e:\n    print('ERR ' + type(e).__name__)\n");

test("B1870 1: a dot product across spaces of different dimension is a ValueError", () => {
  assert.equal(r("E.vector_field(x, y).dot(E3.vector_field(1, 2, 3)).expr()"), "ERR ValueError");
  assert.equal(r("E.vector_field(x, y).dot(E.vector_field(1, 2)).expr()"), "x + 2*y");
});

test("B1870 2: the curl below dimension 3 is a ValueError", () => {
  assert.equal(r("curl(E.vector_field(-y, x)).display()"), "ERR ValueError");
  assert.equal(sage("try:\n    curl(E.vector_field(-y, x))\nexcept ValueError as e:\n    print(e)\n"),
    "the curl is not defined in dimension lower than 3");
});

test("B1870 3: the metric's components by index", () => {
  assert.equal(r("(E.metric()[1, 1], E.metric()[1, 2], E.metric()[2, 2])"), "(1, 0, 1)");
});

test("B1870 4: vector field components are indexed from 1, index 0 is an IndexError", () => {
  assert.equal(r("E.vector_field(1, 2)[0]"), "ERR IndexError");
  assert.equal(r("(E.vector_field(1, 2)[1], E.vector_field(1, 2)[2])"), "(1, 2)");
  assert.equal(r("E.vector_field(1, 2)[3]"), "ERR IndexError");
});

test("B1870 5: a dimension that is not an integer is a TypeError", () => {
  assert.equal(r("EuclideanSpace(2.5)"), "ERR TypeError");
  assert.equal(sage("try:\n    EuclideanSpace(2.5)\nexcept TypeError as e:\n    print(e)\n"), "the manifold dimension must be an integer");
  assert.equal(r("EuclideanSpace(ZZ(2))"), "Euclidean plane E^2");
});

test("B1870 6: a point needs as many coordinates as the dimension", () => {
  assert.equal(r("E((1,))"), "ERR ValueError");
  assert.equal(r("E((1, 2, 3))"), "ERR ValueError");
  assert.equal(sage("try:\n    E((1,))\nexcept ValueError as e:\n    print(e)\n"), "the number of coordinates must be equal to the manifold's dimension");
  assert.equal(r("E((1, 2)).coord()"), "(1, 2)");
});
