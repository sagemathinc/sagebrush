import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const CLI = __dirname + "/../src/cli.js";

test("where= masks of Sage objects: a polynomial is one truth value, a vector a sequence", () => {
  const r = spawnSync(process.execPath, [CLI, "--sage", "-c", [
    "import numpy as np",
    "R.<x> = QQ[]",
    "A = [[1, 10, 100]]",
    "for m in ([x - x, x, x^2 + 1], [[x, 0, 1]], [vector([0, 1, 1])], [vector(RDF, [0, 1, 1])], [vector(GF(7), [0, 1, 1])], [Set([1]), Set([]), 1]):",
    "    print(np.sum(A, where=m))",
    "print(np.clip(A, 2, 3, out=np.zeros((1, 3), int), where=[x - x, x, x^2 + 1]))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.stderr, "");
  assert.deepEqual(r.stdout.trim().split("\n"), ["110", "101", "110", "110", "110", "101", "[[0 3 3]]"]);
});
