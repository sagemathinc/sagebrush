import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

test("str casing, predicates and repr match CPython's Unicode 16 behavior", () => {
  const name = "str_unicode_cases.py";
  const cases = join(__dirname, "..", "..", "test", name);
  const want = execFileSync("python3", [cases], { encoding: "utf8" }).split("\n");
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), cases], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});
