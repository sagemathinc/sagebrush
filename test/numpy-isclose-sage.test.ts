import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const cli = join(__dirname, "..", "src", "cli.js");

test("np.isclose and np.allclose of Sage's own numbers: by their own arithmetic", () => {
  const program = `
import numpy as np
from fractions import Fraction
print(np.isclose(1, pi), np.isclose(3.14159265358979, pi), np.isclose(pi, 3.1415926), np.allclose([1, pi], [1, pi]))
print(np.isclose(1, oo), np.isclose(oo, float('inf')), np.isclose(1, Fraction(1)), np.isclose(Fraction(1), 1), np.isclose(GF(7)(1), 1))
print(np.isclose([1, 2.0], [float('inf'), 2.0]), np.isclose(1, float('inf')), np.allclose([1, 2], [1, float('inf')]))
`;
  const out = execFileSync("node", [cli, "--sage", "-c", program], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), ["False True True True", "False True True True True", "[False  True] False False"]);
});

test("np.isclose and np.allclose beside Sage's oo and -oo in lists and arrays: close to an infinity is that infinity alone", () => {
  const program = `
import numpy as np
inf = float('inf')
print(np.isclose([1.0, 2.0], [oo, 2.0]), np.isclose([1.0], [oo]), np.isclose([1.0], [-oo]), np.isclose([pi, 1/2], [oo, oo]), np.isclose(1.0, [oo, 1]))
print(np.isclose([oo, 2.0], [1.0, 2.0]), np.isclose([1, 2], oo), np.isclose(np.array([oo, -oo]), 1), np.isclose(oo, 1.0), np.isclose(1/2, oo))
print(np.isclose(oo, oo), np.isclose(oo, -oo), np.isclose([oo, -oo], [oo, oo]), np.isclose([1.0, oo], np.array([1.0, oo])[::-1]))
print(np.isclose([oo, oo, 1], [inf, -inf, inf]), np.isclose(np.array([inf, -inf]), np.array([oo, oo])), np.isclose(inf, oo), np.isclose(pi, inf))
print(np.allclose([1.0], [oo]), np.allclose([1, oo], [1, oo]), np.allclose([1, 2], np.array([[1, 2], [1, oo]])))
print([np.isclose([1.0, 2.0], [oo, 2.0], **k).tolist() for k in ({'rtol': 0.0}, {'atol': 0.0}, {'rtol': 0.0, 'atol': 0.0}, {'atol': 1.0})])
for f in (lambda: np.isclose([1.0, 2.0], [oo, 2.0], equal_nan=True), lambda: np.testing.assert_allclose([1.0, 2.0], [oo, 2.0])):
    try:
        print(f())
    except TypeError:
        print("TypeError")
`;
  const out = execFileSync("node", [cli, "--sage", "-c", program], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), [
    "[False  True] [False] [False] [False False] [False  True]",
    "[False  True] [False False] [False False] False False",
    "True False [ True False] [False False]",
    "[ True False False] [ True False] True False",
    "False True False",
    "[[False, True], [False, True], [False, True], [False, True]]",
    "TypeError", "TypeError",
  ]);
});
