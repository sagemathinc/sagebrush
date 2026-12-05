import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

test("fill_diagonal agrees with NumPy 2.5.1, mutates strided bases and returns None", () => {
  const root = join(__dirname, "../..");
  const actual = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), join(root, "test/numpy_fill_diagonal_cases.py")], {
    encoding: "utf8", timeout: 60_000,
  });
  assert.equal(actual, readFileSync(join(root, "test/numpy_fill_diagonal_cases.out"), "utf8"));
});

test("issue 4156: the default float array becomes identity in place and the result is None", () => {
  const code = "import numpy as np\na = np.zeros((3, 3))\nr = np.fill_diagonal(a, 1)\nprint(a)\nprint(r)";
  const actual = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", code], { encoding: "utf8", timeout: 30_000 });
  // Recorded from the pinned real NumPy, independently of the target implementation.
  assert.equal(actual, "[[1. 0. 0.]\n [0. 1. 0.]\n [0. 0. 1.]]\nNone\n");
});
