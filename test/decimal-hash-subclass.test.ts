import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const file = __dirname + "/../../test/decimal_hash_subclass_cases.py";
test("Decimal subclass hashes use the stored sign and special value, as CPython", () => {
  const want = readFileSync(file.replace(/\.py$/, ".out"), "utf8");
  assert.equal(execFileSync("python3", [file], { encoding: "utf8" }), want);
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", file], { encoding: "utf8" });
  assert.equal(got, want);
});
