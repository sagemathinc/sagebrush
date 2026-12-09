import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A subclass of complex or bytes made from an exact instance is a new object,
// as CPython's: the argument keeps its own type (C(z) once re-typed z itself,
// and np.complex128(z), a complex subclass, did too).
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("C(z) for a complex or bytes subclass leaves z's type alone", () => {
  assert.equal(py(`
import numpy as np
class C(complex): pass
class B(bytes): pass
z = 1+2j
c = C(z)
print(type(z).__name__, c is z, type(c).__name__, c)
w = np.complex128(z)
print(type(z).__name__, w is z, type(w).__name__, w == z)
b = b"xy"
bb = B(b)
print(type(b).__name__, bb is b, type(bb).__name__, bb)
`), "complex False C (1+2j)\ncomplex False complex128 True\nbytes False B b'xy'\n");
});
