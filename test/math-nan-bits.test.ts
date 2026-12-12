import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The math module's NaN results, sign, quiet bit and payload, against CPython's (test/math_nan_bits_cases.py).
// Only where the engine keeps NaN payloads: JavaScriptCore (Bun) makes every NaN its canonical one.
const TEST = __dirname + "/../../test/";
// (V8, Node's engine, keeps them: there the skip would hide a regression, so it is refused)
const keepsPayloads = (() => {
  const f = new Float64Array(1), u = new BigUint64Array(f.buffer);
  u[0] = 0x7ff8000000000003n;
  const x = f[0];
  f[0] = x + 0;
  return u[0] === 0x7ff8000000000003n;
})();
if (!keepsPayloads && typeof process !== "undefined" && process.versions?.v8 && !(globalThis as any).Bun) throw new Error("V8 made a NaN canonical: the NaN-bits test would be skipped");
test("math's NaN results are CPython's bit for bit: quieted, kept or chosen as glibc and CPython do", { skip: !keepsPayloads && "this engine makes every NaN canonical" }, () => {
  const name = "math_nan_bits_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" }).split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
  // (not vacuous: CPython printed every function's row and the inventory line)
  assert.ok(want.length > 30 && want.some((l) => l.startsWith("inventory ")), "the case file printed its rows");
});
