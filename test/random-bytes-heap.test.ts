import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// RandomState.bytes and Generator.bytes (lib/numpy/random.py _bytes) pack their 32-bit words in the array itself: a
// 4 MiB draw fits in a 256 MiB heap, as it did before #6640's fix (a Python int and a bytes object per word took
// ~60 bytes of heap per byte drawn, and aborted the process). The ends are NumPy 2.5.1's (seed 0).
test("a 4 MiB bytes() draw under a 256 MiB heap is NumPy's (RandomState and Generator)", () => {
  const src = [
    "import numpy as np",
    "for r in (np.random.RandomState(0), np.random.default_rng(0)):",
    "    b = r.bytes(4_194_304)",
    "    print(len(b), b[:8].hex(), b[-4:].hex())",
  ].join("\n");
  const out = execFileSync(process.execPath, ["--max-old-space-size=256", __dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });
  assert.equal(out, "4194304 ac0a7f8c2faac497 f365123c\n4194304 5f82c2d9cfeb0fa3 57c43e5d\n");
});
