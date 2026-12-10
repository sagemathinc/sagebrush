import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// (a NumPy complex scalar given a real dtype is cast as its 0-d array is: the real part, with NumPy's
// ComplexWarning, and a bool from both parts, unwarned; a Python complex, or a subclass of it, is still refused.
// SciPy's OdeSolver.fun relies on it, np.asarray(fun(t, y), dtype), #5547)
const run = (src: string): string =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });

test("np.asarray of a NumPy complex scalar into a real dtype keeps the real part, with ComplexWarning", () => {
  assert.equal(run(`
import numpy as np, warnings
class C(complex): pass
for f in (lambda: np.asarray(np.complex128(2+3j), dtype=float), lambda: np.array(np.complex64(2+3j), dtype=np.float32),
          lambda: np.array(np.complex128(-2.5+3j), dtype=int), lambda: np.array(np.complex128(0+3j), dtype=bool),
          lambda: np.array(np.complex128(2+3j), dtype=complex), lambda: np.array(1+2j, dtype=float),
          lambda: np.array(C(1+2j), dtype=float)):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            print(repr(r), [x.category.__name__ for x in w])
        except TypeError:
            print("TypeError", len(w))
`), [
    "array(2.) ['ComplexWarning']",
    "array(2., dtype=float32) ['ComplexWarning']",
    "array(-2) ['ComplexWarning']",
    "array(True) []",
    "array(2.+3.j) []",
    "TypeError 0",
    "TypeError 0",
    "",
  ].join("\n"));
});
