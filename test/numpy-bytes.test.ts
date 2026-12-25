import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// bytes(a), bytearray(a) and bytearray.extend(a) of an ndarray take its raw bytes in C order, never its items one byte
// each, which is silently wrong for every item size but one. Compared with CPython's NumPy
// (test/numpy_bytes_cases.py).
const TEST = __dirname + "/../../test/";
const cli = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
test("bytes() and bytearray() of an ndarray are NumPy's", () => {
  const name = "numpy_bytes_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" }).split("\n");
  const got = cli(TEST + name).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});
// (NumPy gives their storage, which has another layout here)
test("a string or object array is refused, not read item by item", () => {
  const got = cli("-c", `
import numpy as np
for a in (np.array(["ab", "c"]), np.array([1, 2], dtype=object)):
    for f in (bytes, bytearray, bytearray().extend):
        try: print(f(a))
        except TypeError: print("TypeError")
`);
  assert.equal(got, "TypeError\n".repeat(6));
});
