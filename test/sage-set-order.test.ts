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

test("field membership and shifted range prefixes stay bounded", () => {
  const src = "print(1 in Set(CC), Set(range(9000000, 9900000))[:3])";
  const out = execFileSync(process.execPath, ["--max-old-space-size=192", __dirname + "/../src/cli.js", "--sage", "-c", src],
    { encoding: "utf8", timeout: 15000, killSignal: "SIGKILL" });
  assert.equal(out.trim(), "True [9000000, 9000001, 9000002]");
});
