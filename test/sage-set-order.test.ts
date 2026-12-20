import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("symmetric difference terminates when several residues match one entry", () => {
  const src = `A = Set([Mod(1, p**2) for p in [2, 3, 5, 7, 11, 13]])
B = Set([Mod(1, 30030)] + list(range(2, 11)))
print(len(A.symmetric_difference(B)))`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src],
    { encoding: "utf8", timeout: 15000, killSignal: "SIGKILL" });
  assert.equal(out.trim(), "14");
});
