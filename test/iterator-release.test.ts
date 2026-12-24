import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// An ndarray's iterator at its end lets go of the array, as NumPy's does: the object the array held is collected while
// the iterator itself is still there (one not at its end holds it).
const CLI = join(__dirname, "../src/cli.js");
const PRELOAD = join(__dirname, "../../test/gc-after-run.cjs");
const PROGRAM = `
import weakref
import numpy as np

class Box:
    pass

def make(name, shape, run):
    x = Box()
    w = weakref.ref(x, lambda _: print("collected", name, flush=True))
    it = iter(np.array([x], dtype=object).reshape(shape))
    if run:
        list(it)
    return w, it

kept = [make("1-d", (1,), True), make("2-d", (1, 1), True), make("not at its end", (1,), False)]
print("done")
`;

test("an ndarray's iterator at its end no longer holds the array", () => {
  const out = execFileSync(process.execPath, ["--expose-gc", "--require", PRELOAD, CLI, "-c", PROGRAM], { encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").sort(), ["collected 1-d", "collected 2-d", "done"]);
});
