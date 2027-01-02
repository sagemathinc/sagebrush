import test from "node:test";
import assert from "node:assert/strict";

// The library asks the symbolic engine some questions by their errors (is it a polynomial in x? is the system linear?).
// Such an error is a plain reply: thrown, it trapped the WebAssembly engine, and each question cost an engine instance,
// also under a call that then answered.  A script of answered solves ran out of the memory its instances were counted for.
// (always on the WebAssembly engine, whichever the environment asks for: the native one has no instances)
process.env.SAGEBRUSH_ENGINE = "wasm";
const c = require("../src/compile.js");
const E = require("../src/runtime/engine");
// (chosen, and not what is left when the native one can't start: that says "wasm" too)
test("these tests have chosen the WebAssembly engine", () => {
  assert.deepEqual(E.engineInfo(), { backend: "wasm", why: "SAGEBRUSH_ENGINE=wasm" });
});
const H = E.retireTest;
const GiB = 2 ** 30;

/** The lines run, and what they leave in `out`, as text. */
function run(code: string): string {
  c.execModule(`from sage_all import *\nx, y, a, n = var('x y a n')\nout = []\ndef say(f):\n    try:\n        out.append(str(f()))\n    except Exception as e:\n        out.append(type(e).__name__ + ': ' + str(e))\n${code}\nimport sys\nsys._said = '\\n'.join(out)\n`, "<test>", "__main__");
  return String(c.R.importModule("sys")._said);
}

test("a question answered by an error costs no engine instance, and says what it always said", async () => {
  if (c.initParser) await c.initParser();
  c.R.importModule("sys").path.push(c.libDir());
  H.setTotals({ instance: null, shared: [3 * GiB, 0], uncertified: 0 });
  try {
    run("say(lambda: (x + 1).degree(x))");
    const id = H.state().liveId, retired = H.state().pending.length;
    assert.ok(id > 0);
    const said = run(`
say(lambda: sin(x).is_polynomial(x))
say(lambda: sin(x).degree(x))
say(lambda: (x*sin(x)).coefficient(x, 1))
say(lambda: solve([x + y == 3, x*y == 2], x, y))
say(lambda: solve([x^2 + y^2 == 1, x^3 == y], x, y))
say(lambda: solve([exp(x) + y == 1, x + y == 2], [x, y]))
say(lambda: solve(abs(x - 1) == 2, x))
say(lambda: sum(1/n^2, n, 1, oo))
say(lambda: bool(log(x) == 1))
say(lambda: solve([x + y == 3, x - y == 1], x, y))
say(lambda: all(not sin(x + k).is_polynomial(x) for k in range(2000)))
say(lambda: expand((x + 1)^3))`.replace(/\^/g, "**"));
    assert.deepEqual(said.split("\n"), [
      "False",
      "ValueError: sin(x) is not a polynomial in x",
      "sin(x)",
      "[[x == 2, y == 1], [x == 1, y == 2]]",
      "NotImplementedError: solve: this system (x^2 + y^2 == 1, x^3 == y) is not solved; it is not polynomial over QQ, or no equation can be solved for one of its variables",
      "NotImplementedError: solve: this system (y + e^x == 1, x + y == 2) is not solved; it is not polynomial over QQ, or no equation can be solved for one of its variables",
      "[0 == abs(x - 1) - 2]",
      "1/6*pi^2",
      "False",
      "[[x == 2, y == 1]]",
      "True",
      "x^3 + 3*x^2 + 3*x + 1",
    ]);
    assert.deepEqual([H.state().liveId, H.state().pending.length], [id, retired], "the same instance, and none retired");
    // (a retired instance is counted, and the next one says the same)
    H.retire();
    assert.equal(H.state().pending.length, retired + 1);
    assert.equal(run("say(lambda: sin(x).degree(x))"), "ValueError: sin(x) is not a polynomial in x");
    assert.notEqual(H.state().liveId, id);
  } finally {
    H.setTotals(null);
  }
});

test("a call refused as a whole costs no engine instance, and says what it always said", async () => {
  if (c.initParser) await c.initParser();
  c.R.importModule("sys").path.push(c.libDir());
  H.setTotals({ instance: null, shared: [3 * GiB, 0], uncertified: 0 });
  try {
    run("say(lambda: expand((x + 1)^2))".replace(/\^/g, "**"));
    const id = H.state().liveId, retired = H.state().pending.length;
    assert.ok(id > 0);
    const said = run(`
y = function('y')
say(lambda: x/SR(0))
say(lambda: SR(0)^-1)
say(lambda: SR('1/0'))
say(lambda: integrate(1/x, x, 0, 1))
say(lambda: taylor(log(x), x, 0, 3))
say(lambda: (sin(x)/x).partial_fraction(x))
say(lambda: limit(sin(1/x)*floor(x), x=0))
say(lambda: diff(x^3, x, -1))
say(lambda: desolve(diff(y(x), x) - sin(x*y(x)), y(x)))
say(lambda: integrate(x^2, x, 0, 1))`.replace(/\^/g, "**"));
    assert.deepEqual(said.split("\n"), [
      "ZeroDivisionError: symbolic division by zero",
      "ValueError: power::eval(): division by zero",
      "ZeroDivisionError: symbolic division by zero",
      "ValueError: Integral is divergent.",
      "NotImplementedError: the expansion has a logarithmic term (log of something that vanishes)",
      "NotImplementedError: partial_fraction: only rational functions with rational coefficients are implemented in sagebrush yet",
      "ValueError: limit of sin at Infinity not found",
      "ValueError: derivative counts must be nonnegative",
      "NotImplementedError: desolve: this type of equation is not supported yet",
      "1/3",
    ]);
    assert.deepEqual([H.state().liveId, H.state().pending.length], [id, retired], "the same instance, and none retired");
  } finally {
    H.setTotals(null);
  }
});
