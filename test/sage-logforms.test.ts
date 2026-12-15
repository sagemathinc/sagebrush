import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("Baker zero certificates, principal branches and normal forms", () => {
  const output = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage",
    __dirname + "/../../test/sage_logforms.sage"], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(output.trim().split("\n"), [
    "matching zeros", "additional zeros", "nonzeros", "normal forms", "fallback",
  ]);
});
