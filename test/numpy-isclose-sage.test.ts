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
